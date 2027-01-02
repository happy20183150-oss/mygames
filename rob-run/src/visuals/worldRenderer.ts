import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { GameEvent, GameSettings, GameSnapshot, IWorldRenderer, MapId } from '../types/contracts';
import { CityVisuals, createCity, type Daylight } from './cityBuilder';
import { EntityLayer } from './entityMeshes';
import { MaterialLibrary } from './materials';
import { VfxSystem } from './vfxSystem';

/** Late-afternoon sun hanging over the bay to the south-west; the golden-hour reflections are baked around it. */
const SUN_DIR = new THREE.Vector3(-0.62, 0.62, 0.66).normalize();

type Quality = GameSettings['graphicsQuality'];

/*
 * three shades every pixel with every point light, even ones that are off or out of
 * range. Sirens, interiors and muzzle flash are dark nearly everywhere, so skip them there.
 * Point lights come first in the chunk, hence the single replacement.
 */
THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.replace(
  /(getPointLightInfo\([\s\S]*?)(\n\s*)(RE_Direct\( directLight)/,
  '$1$2if ( directLight.visible ) $3'
);

/** Shadows melt away over the last stretch of the map, so the tight gameplay frustum never shows its edge. */
THREE.ShaderChunk.shadowmap_pars_fragment = THREE.ShaderChunk.shadowmap_pars_fragment.replace(
  'return mix( 1.0, shadow, shadowIntensity );',
  `vec2 shadowRim = abs( shadowCoord.xy - 0.5 );
		return mix( 1.0, shadow, shadowIntensity * smoothstep( 0.5, 0.43, max( shadowRim.x, shadowRim.y ) ) );`
);

interface Tier {
  /** Smallest and largest pixel ratio. A floor above 1 supersamples ordinary desktop monitors. */
  minRatio: number;
  maxRatio: number;
  /** Keeps 5K+ displays from multiplying the shading bill. */
  maxPixels: number;
  shadowMap: number;
  /** Strength of the contrast-adaptive sharpening in the grade pass. */
  sharpness: number;
  /** Renders through the HDR pipeline (MSAA, bloom, grade). */
  hdr: boolean;
  /** Edge clean-up on the finished image. */
  smaa: boolean;
  /** Median frame time (ms) above which resolution is traded for speed; null never trades. */
  slowMs: number | null;
}
const QUALITY: Record<Quality, Tier> = {
  ultra: { minRatio: 1.5, maxRatio: 2, maxPixels: 8.3e6, shadowMap: 4096, sharpness: 0.38, hdr: true, smaa: true, slowMs: null },
  high: { minRatio: 1.25, maxRatio: 2, maxPixels: 5.5e6, shadowMap: 4096, sharpness: 0.24, hdr: true, smaa: false, slowMs: 26 },
  standard: { minRatio: 0, maxRatio: 1.25, maxPixels: 2.5e6, shadowMap: 2048, sharpness: 0, hdr: false, smaa: false, slowMs: 18.5 }
};

/**
 * Trades resolution for frame rate on GPUs that cannot keep up, and hands it back once they can. Judges
 * the median of a window of real frame intervals, so hitches do not count, and takes a step back when
 * rendering fewer pixels did not help (a 30 Hz display, or a busy CPU).
 */
class ResolutionGovernor {
  private static readonly WINDOW = 48;
  private static readonly WARMUP = 60;
  /** Comfortably fast: there is room for more pixels. */
  private static readonly FAST_MS = 15;
  private static readonly FLOOR = 0.8;
  scale = 1;
  private samples: number[] = [];
  private skip = ResolutionGovernor.WARMUP;
  private last = 0;
  private before: { scale: number; ms: number } | null = null;
  private settled = false;
  /** Best median seen: the display's own cadence once vsync is the limit. */
  private cadence = Infinity;
  /** Comfortable windows in a row, and how many a step up costs. Doubles after every relapse, so it cannot see-saw. */
  private calm = 0;
  private patience = 2;

  /** Call when the canvas or quality changes: the old measurements no longer apply. */
  reset(): void {
    this.scale = 1;
    this.settled = false;
    this.before = null;
    this.cadence = Infinity;
    this.calm = 0;
    this.patience = 2;
    this.rest();
  }

  private rest(): void {
    this.samples.length = 0;
    this.skip = ResolutionGovernor.WARMUP;
  }

  /** Feeds one frame. `ratio` is the pixel ratio at full scale. Returns true when `scale` changed. */
  tick(now: number, ratio: number, slowMs: number): boolean {
    const ms = now - this.last;
    this.last = now;
    // Tab switches and loading stalls say nothing about the GPU
    if (this.settled || ms > 250) return false;
    if (this.skip > 0) {
      this.skip--;
      return false;
    }
    this.samples.push(ms);
    if (this.samples.length < ResolutionGovernor.WINDOW) return false;
    const median = this.samples.sort((a, b) => a - b)[this.samples.length >> 1];
    this.rest();
    this.cadence = Math.min(this.cadence, median);
    if (this.before && median > this.before.ms * 0.94) {
      this.scale = this.before.scale;
      this.settled = true;
      return true;
    }
    this.before = null;
    const floor = Math.min(1, (ResolutionGovernor.FLOOR * Math.min(1, ratio)) / ratio);
    if (median > slowMs) {
      this.calm = 0;
      if (this.scale <= floor + 0.01) return false;
      this.before = { scale: this.scale, ms: median };
      this.patience = Math.min(32, this.patience * 2);
      this.scale = Math.max(floor, this.scale * Math.max(0.72, Math.sqrt(16 / median)));
      return true;
    }
    if (this.scale >= 1) return false;
    // A 60 Hz display never reports under 16.6 ms, so holding its cadence counts as headroom too
    if (median >= ResolutionGovernor.FAST_MS && median > this.cadence * 1.05) {
      this.calm = 0;
      return false;
    }
    if (++this.calm < this.patience) return false;
    this.calm = 0;
    this.scale = Math.min(1, this.scale * 1.08);
    return true;
  }
}

const clampUnit = (v: number): number => Math.min(1, Math.max(0, v));

/** Lifts sky and haze in the HDR path so they survive the filmic curve as bright as in the direct path. */
const HDR_SKY_GAIN = 1.3;

/** What a map adds to the shared sky: how far the haze lets you see and how wide the shadows reach. */
interface Mood {
  fogNear: number;
  fogFar: number;
  sunPower: number;
  fill: number;
  /** Half-width of the shadow frustum in play / on the title orbit. */
  shadow: number;
  /** The same in ultra: half the area, so twice the shadow texels on everything nearby. */
  shadowTight: number;
  titleShadow: number;
  titleCentre: [number, number];
}
const MOODS: Record<MapId, Mood> = {
  city: { fogNear: 150, fogFar: 760, sunPower: 1, fill: 1, shadow: 66, shadowTight: 46, titleShadow: 150, titleCentre: [0, -12] },
  // Clearer and warmer light up on the desert hill
  home: { fogNear: 90, fogFar: 620, sunPower: 1.06, fill: 1.1, shadow: 30, shadowTight: 24, titleShadow: 34, titleCentre: [0, 0] },
  casino: { fogNear: 60, fogFar: 260, sunPower: 1, fill: 1, shadow: 26, shadowTight: 22, titleShadow: 26, titleCentre: [0, 0] }
};

/** One moment of the day. Sky colours are graded in display space, light colours are ordinary sRGB. */
interface SkyKey {
  hour: number;
  horizon: number;
  mid: number;
  zenith: number;
  /** Key light: the sun, or the moon after dark. */
  light: number;
  power: number;
  skyFill: number;
  groundFill: number;
  fill: number;
  /** Reflection weights: tropical day, golden hour, neon night. */
  env: [number, number, number];
  /** 0 = lamps off, 1 = the city runs on neon. */
  night: number;
  /** Strength of the warm glow around a low sun. */
  gold: number;
}
const NIGHT: Omit<SkyKey, 'hour'> = {
  horizon: 0x3a2a5e, mid: 0x171d4a, zenith: 0x070a20, light: 0x9fb8ff, power: 0.62,
  skyFill: 0x6d7fd0, groundFill: 0x6a4a78, fill: 0.52, env: [0, 0, 1], night: 1, gold: 0
};
const SKY_KEYS: SkyKey[] = [
  { hour: 0, ...NIGHT },
  { hour: 4.6, ...NIGHT },
  {
    hour: 5.6, horizon: 0xb97a92, mid: 0x4f5a98, zenith: 0x17234f, light: 0xffb58a, power: 0,
    skyFill: 0x8f9bd8, groundFill: 0x8a6680, fill: 0.62, env: [0, 0.22, 0.6], night: 0.8, gold: 0.35
  },
  {
    hour: 6.6, horizon: 0xf7b596, mid: 0x9db3da, zenith: 0x3c69ab, light: 0xffc79a, power: 2.1,
    skyFill: 0xcdd6f4, groundFill: 0xc99b86, fill: 0.85, env: [0.2, 0.7, 0], night: 0.12, gold: 0.8
  },
  {
    hour: 8.2, horizon: 0xf0e2cc, mid: 0xa2d8ee, zenith: 0x3b95dc, light: 0xfff0d6, power: 3.4,
    skyFill: 0xd6ebff, groundFill: 0xd2b48e, fill: 1, env: [0.9, 0.12, 0], night: 0, gold: 0.25
  },
  {
    hour: 12, horizon: 0xd6ecf3, mid: 0x86d0f0, zenith: 0x1c7bd4, light: 0xfff7e8, power: 3.9,
    skyFill: 0xd2eaff, groundFill: 0xd6bd98, fill: 1.05, env: [1, 0, 0], night: 0, gold: 0
  },
  {
    hour: 15.2, horizon: 0xf0dcb8, mid: 0x8ccfe9, zenith: 0x2580ce, light: 0xffecca, power: 3.8,
    skyFill: 0xd0e8ff, groundFill: 0xd8ae7c, fill: 1, env: [0.7, 0.3, 0], night: 0, gold: 0.35
  },
  {
    hour: 16.8, horizon: 0xf4c08c, mid: 0x93cbe0, zenith: 0x2f83c8, light: 0xffdcaa, power: 3.5,
    skyFill: 0xcfe6ff, groundFill: 0xd9a066, fill: 0.95, env: [0, 1, 0], night: 0.04, gold: 1
  },
  {
    hour: 18, horizon: 0xff9f62, mid: 0xe08a9c, zenith: 0x4a5fa8, light: 0xffa564, power: 2.7,
    skyFill: 0xd8b8d8, groundFill: 0xd08a66, fill: 0.86, env: [0, 0.86, 0.1], night: 0.3, gold: 1.1
  },
  {
    hour: 18.8, horizon: 0xe8706e, mid: 0x9a5596, zenith: 0x2b2f70, light: 0xff7f5c, power: 0.5,
    skyFill: 0xa88cd0, groundFill: 0x96607a, fill: 0.7, env: [0, 0.4, 0.55], night: 0.72, gold: 0.7
  },
  {
    hour: 19.2, horizon: 0xb8567e, mid: 0x5f3f8c, zenith: 0x191d50, light: 0x9fb8ff, power: 0,
    skyFill: 0x8a80d0, groundFill: 0x7a5078, fill: 0.6, env: [0, 0.2, 0.8], night: 0.92, gold: 0.35
  },
  { hour: 20.4, ...NIGHT },
  { hour: 24, ...NIGHT }
];
/** The gaming hall never sees the sky: warm chandelier light at any hour. */
const HALL: SkyKey = {
  hour: 0, horizon: 0x2a1410, mid: 0x20100c, zenith: 0x120806, light: 0xffdfae, power: 1.15,
  skyFill: 0xffe2b8, groundFill: 0x8a3a30, fill: 0.72, env: [0, 0.34, 0.5], night: 1, gold: 0
};

/** Sun up from 05:30 to 19:00, arcing over the bay side; the moon takes the opposite shift. */
const SUNRISE = 5.5;
const SUNSET = 19;
/** Moment the key light changes hands; its power is zero on both sides of the swap. */
const MOON_UP = 19.2;
const MOON_DOWN = 5.6;

function createSky(): THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial> {
  // Graded in display space, then linearised so the horizon matches the scene fog in both render paths.
  const raw = (hex: number): THREE.Color => new THREE.Color().setHex(hex, THREE.LinearSRGBColorSpace);
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
    toneMapped: false,
    uniforms: {
      uSun: { value: SUN_DIR.clone() },
      uMoon: { value: new THREE.Vector3(0, 1, 0) },
      uHorizon: { value: raw(SKY_KEYS[7].horizon) },
      uMid: { value: raw(SKY_KEYS[7].mid) },
      uZenith: { value: raw(SKY_KEYS[7].zenith) },
      uNight: { value: 0 },
      uGold: { value: 1 },
      uGain: { value: 1 },
      uDisc: { value: 0 },
      uTime: { value: 0 }
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uSun, uMoon, uHorizon, uMid, uZenith;
      uniform float uTime, uGain, uDisc, uNight, uGold;
      varying vec3 vDir;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      float fbm(vec2 p) {
        float a = 0.5, s = 0.0;
        for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.07 + 3.1; a *= 0.5; }
        return s;
      }
      float hash3(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
      /** One lattice of stars: sparse cells, each with its own size, tint and twinkle. */
      vec3 stars(vec3 d, float scale, float rare) {
        vec3 g = d * scale, id = floor(g);
        float r = hash3(id);
        if (r < rare) return vec3(0.0);
        vec3 o = vec3(hash3(id + 3.1), hash3(id + 7.7), hash3(id + 13.3)) * 0.5 + 0.25;
        float k = hash3(id + 19.9);
        float glow = smoothstep(0.2 + 0.12 * k, 0.0, length(g - id - o));
        float twinkle = 0.72 + 0.28 * sin(uTime * (1.2 + k * 2.6) + k * 40.0);
        return mix(vec3(0.72, 0.82, 1.0), vec3(1.0, 0.86, 0.7), k) * glow * twinkle * (0.35 + 0.9 * k * k);
      }
      void main() {
        vec3 d = normalize(vDir);
        float h = max(d.y, 0.0);
        vec3 col = mix(uHorizon, uMid, smoothstep(0.015, 0.26, h));
        col = mix(col, uZenith, smoothstep(0.2, 0.85, h));
        float sd = max(dot(d, uSun), 0.0);
        float up = smoothstep(-0.06, 0.03, uSun.y);
        col += vec3(1.0, 0.72, 0.38) * (pow(sd, 7.0) * 0.24 * uGold + pow(sd, 70.0) * 0.4) * up;
        float disc = smoothstep(0.9988, 0.9994, sd) * up;
        col += vec3(1.0, 0.95, 0.8) * disc;
        // Peach-pink belt hugging the horizon
        col = mix(col, vec3(1.0, 0.66, 0.58), 0.5 * min(uGold, 1.0) * smoothstep(0.02, 0.07, h) * smoothstep(0.26, 0.09, h));
        vec2 cp = d.xz / (h + 0.16);
        float c = smoothstep(0.52, 0.82, fbm(cp * vec2(0.9, 1.9) + uTime * 0.006)) * smoothstep(0.03, 0.22, h);
        float dark = uNight * uNight;
        if (dark > 0.02) {
          float clear = dark * smoothstep(0.04, 0.3, h) * (1.0 - c * 0.85);
          col += (stars(d, 95.0, 0.982) + stars(d, 190.0, 0.988) * 0.7) * clear;
          // Milky haze across the zenith
          float band = exp(-pow(dot(d, normalize(vec3(0.5, 0.35, -0.8))) * 4.0, 2.0));
          col += vec3(0.1, 0.09, 0.17) * band * fbm(d.xz * 5.0 + 4.0) * clear;
        }
        float md = max(dot(d, uMoon), 0.0);
        float ang = sqrt(max(0.0, 2.0 - 2.0 * md));
        float moon = smoothstep(0.036, 0.0335, ang) * uNight;
        vec3 mx = normalize(cross(vec3(0.0, 1.0, 0.0), uMoon));
        vec2 face = vec2(dot(d, mx), dot(d, cross(uMoon, mx))) / 0.036;
        float maria = smoothstep(0.42, 0.7, fbm(face * 1.6 + 5.0));
        vec3 moonCol = vec3(1.0, 0.97, 0.88) * (1.0 - 0.3 * maria) * (1.0 - 0.28 * dot(face, face));
        col += vec3(0.55, 0.64, 1.0) * (exp(-ang * 26.0) * 0.4 + exp(-ang * 6.0) * 0.14) * uNight;
        vec3 cloud = mix(vec3(1.0, 0.93, 0.84), vec3(1.0, 0.86, 0.68), sd * min(uGold, 1.0));
        // After dark the clouds only catch the glow of the city from below
        cloud = mix(cloud, uMid * 1.25 + uHorizon * 0.28 + vec3(0.18, 0.2, 0.3) * pow(md, 12.0), uNight);
        col = mix(col, cloud, c * 0.6);
        col = mix(min(col, vec3(1.0)), moonCol, moon * (1.0 - c * 0.5));
        vec3 lin = mix(col / 12.92, pow((col + 0.055) / 1.055, vec3(2.4)), step(0.04045, col)) * uGain;
        lin += vec3(1.0, 0.82, 0.55) * disc * uDisc;
        lin += moonCol * moon * 0.16 * uDisc;
        // The scene target has six mantissa bits: spread their steps so the long gradients never band
        lin *= 1.0 + (hash(gl_FragCoord.xy) - 0.5) * 0.018;
        gl_FragColor = vec4(lin, 1.0);
        #include <colorspace_fragment>
      }`
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(900, 40, 24), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}

type Surroundings = 'day' | 'golden' | 'night';

/**
 * Surroundings baked once into a PMREM: sky gradient, hot sun disc, bay glitter to the south and a
 * lit / backlit skyline, so lacquer, chrome and storefront glass have real shapes to catch. The night
 * bake trades the sun for a moon, burning windows and bands of neon.
 */
function createEnvironment(renderer: THREE.WebGLRenderer, kind: Surroundings): THREE.WebGLRenderTarget {
  const envScene = new THREE.Scene();
  const geo = new THREE.SphereGeometry(40, 48, 32);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    defines: { [kind.toUpperCase()]: 1 },
    uniforms: { uSun: { value: kind === 'golden' ? SUN_DIR.clone() : new THREE.Vector3(...(kind === 'day' ? [-0.2, 0.9, 0.4] : [0.35, 0.72, 0.6])).normalize() } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uSun;
      varying vec3 vDir;
      float hash(float n) { return fract(sin(n * 91.17) * 43758.5453); }
      void main() {
        vec3 d = normalize(vDir);
        float sd = max(dot(d, uSun), 0.0);
        float toSun = dot(normalize(d.xz + 1e-4), normalize(uSun.xz)) * 0.5 + 0.5;
        #if defined(NIGHT)
        vec3 sky = mix(vec3(0.17, 0.08, 0.2), vec3(0.03, 0.045, 0.14), smoothstep(0.0, 0.35, d.y));
        sky = mix(sky, vec3(0.008, 0.012, 0.045), smoothstep(0.3, 0.9, d.y));
        sky += vec3(7.0, 8.0, 10.0) * smoothstep(0.996, 0.9975, sd) + vec3(0.2, 0.26, 0.5) * pow(sd, 40.0);
        float bay = smoothstep(0.1, 0.4, d.z);
        float az = atan(d.x, -d.z);
        float cell = floor(az * 11.0);
        float roof = (0.06 + 0.24 * hash(cell) * hash(cell + 7.0)) * (1.0 - bay);
        float win = step(0.4, fract(az * 77.0)) * step(0.45, fract(d.y * 60.0)) * step(0.45, hash(cell * 3.1 + floor(d.y * 60.0)));
        vec3 lit = vec3(0.02, 0.025, 0.05) + vec3(1.6, 1.0, 0.5) * win;
        // Neon bands and blade signs down the strip
        float hue = hash(cell + 11.0);
        vec3 neon = hue < 0.33 ? vec3(3.4, 0.3, 1.7) : hue < 0.66 ? vec3(0.2, 2.4, 3.2) : vec3(3.2, 1.5, 0.3);
        lit += neon * step(0.62, hash(cell + 5.0)) * smoothstep(0.012, 0.0, abs(d.y - roof * 0.55 - 0.012));
        vec3 col = mix(sky, lit, step(d.y, roof));
        vec3 street = mix(vec3(0.16, 0.09, 0.11), vec3(0.03, 0.025, 0.04), smoothstep(0.0, -0.5, d.y));
        vec3 lamps = vec3(1.9, 1.05, 0.42) * smoothstep(0.75, 1.0, sin(az * 13.0)) * smoothstep(0.1, 0.02, abs(d.y - 0.06));
        vec3 sea = mix(vec3(0.07, 0.06, 0.13), vec3(0.008, 0.025, 0.06), smoothstep(0.0, -0.3, d.y));
        col = mix(col + lamps * (1.0 - bay), mix(street, sea, bay), step(d.y, 0.0));
        #elif defined(DAY)
        vec3 sky = mix(vec3(0.98, 1.05, 1.05), vec3(0.5, 0.82, 1.08), smoothstep(0.0, 0.22, d.y));
        sky = mix(sky, vec3(0.13, 0.4, 0.86), smoothstep(0.18, 0.8, d.y));
        float puff = sin(d.x * 8.0 + d.z * 3.0) * sin(d.z * 9.0 - d.y * 14.0 + 1.7);
        sky += vec3(0.55) * smoothstep(0.4, 0.95, puff) * smoothstep(0.1, 0.25, d.y) * smoothstep(0.85, 0.4, d.y);
        sky += vec3(1.2, 1.1, 0.9) * pow(sd, 24.0) + vec3(50.0, 47.0, 40.0) * smoothstep(0.9955, 0.9972, sd);
        float bay = smoothstep(0.1, 0.4, d.z);
        float az = atan(d.x, -d.z);
        float cell = floor(az * 11.0);
        float roof = (0.05 + 0.2 * hash(cell) * hash(cell + 7.0)) * (1.0 - bay);
        vec3 lit = mix(vec3(0.42, 0.45, 0.5), vec3(0.98, 0.9, 0.8), hash(cell + 3.0));
        lit *= 1.0 - 0.6 * step(0.5, fract(az * 77.0)) * step(0.5, fract(d.y * 60.0));
        vec3 col = mix(sky, lit, step(d.y, roof));
        vec3 street = mix(vec3(0.55, 0.5, 0.44), vec3(0.3, 0.28, 0.27), smoothstep(0.0, -0.6, d.y));
        vec3 sea = mix(vec3(0.4, 0.72, 0.8), vec3(0.03, 0.28, 0.4), smoothstep(0.0, -0.3, d.y));
        col = mix(col, mix(street, sea, bay), step(d.y, 0.0));
        #else
        vec3 horizon = mix(vec3(0.92, 0.5, 0.42), vec3(1.55, 0.78, 0.3), toSun);
        vec3 sky = mix(horizon, vec3(0.86, 0.5, 0.52), smoothstep(0.0, 0.2, d.y));
        sky = mix(sky, vec3(0.2, 0.44, 0.72), smoothstep(0.12, 0.5, d.y));
        sky = mix(sky, vec3(0.1, 0.26, 0.56), smoothstep(0.45, 1.0, d.y));
        // Long streaky clouds catching the light
        float streak = sin(d.x * 9.0 + d.y * 34.0) * sin(d.z * 7.0 - d.y * 21.0 + 1.7);
        sky += vec3(0.55, 0.32, 0.2) * smoothstep(0.35, 0.95, streak) * smoothstep(0.08, 0.2, d.y) * smoothstep(0.75, 0.3, d.y);
        sky += vec3(1.5, 0.82, 0.32) * pow(sd, 9.0) * 0.8 + vec3(4.0, 2.6, 1.2) * pow(sd, 90.0);
        sky += vec3(46.0, 34.0, 19.0) * smoothstep(0.9955, 0.9972, sd);

        float bay = smoothstep(0.1, 0.4, d.z);
        float az = atan(d.x, -d.z);
        float cell = floor(az * 11.0);
        float roof = (0.05 + 0.2 * hash(cell) * hash(cell + 7.0)) * (1.0 - bay);
        vec3 lit = mix(vec3(0.16, 0.2, 0.3), vec3(1.05, 0.64, 0.4), 1.0 - toSun);
        lit *= 0.7 + 0.5 * hash(cell + 3.0);
        float win = step(0.55, fract(az * 77.0)) * step(0.5, fract(d.y * 60.0)) * step(0.55, hash(cell * 3.1 + floor(d.y * 60.0)));
        lit += vec3(1.5, 0.9, 0.4) * win * 0.8;
        vec3 col = mix(sky, lit, step(d.y, roof));

        vec3 street = mix(vec3(0.42, 0.29, 0.2), vec3(0.24, 0.2, 0.2), smoothstep(0.0, -0.6, d.y));
        vec3 sea = mix(vec3(0.5, 0.42, 0.34), vec3(0.04, 0.2, 0.28), smoothstep(0.0, -0.3, d.y));
        vec3 mirror = vec3(d.x, -d.y, d.z);
        sea += vec3(5.0, 3.0, 1.2) * pow(max(dot(normalize(mirror * vec3(1.0, 0.75, 1.0)), uSun), 0.0), 26.0);
        col = mix(col, mix(street, sea, bay), step(d.y, 0.0));
        #endif
        gl_FragColor = vec4(col, 1.0);
      }`
  });
  envScene.add(new THREE.Mesh(geo, mat));
  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromScene(envScene, 0.008);
  pmrem.dispose();
  geo.dispose();
  mat.dispose();
  return target;
}

/**
 * Crossfades the baked surroundings into one fixed texture. Every reflective material keeps pointing at
 * the same map all day, so dusk costs a single full-screen quad and never touches a shader program.
 */
class Reflections {
  private readonly bakes: THREE.WebGLRenderTarget[];
  private readonly out: THREE.WebGLRenderTarget;
  private readonly quad: FullScreenQuad;
  private readonly material: THREE.ShaderMaterial;
  private readonly weights = new THREE.Vector3(-1, -1, -1);

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.bakes = (['day', 'golden', 'night'] as const).map((k) => createEnvironment(renderer, k));
    const { width, height } = this.bakes[0];
    this.out = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType, format: THREE.RGBAFormat, colorSpace: THREE.LinearSRGBColorSpace,
      magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, generateMipmaps: false, depthBuffer: false
    });
    this.out.texture.mapping = THREE.CubeUVReflectionMapping;
    this.out.texture.name = 'surroundings';
    this.material = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      uniforms: { a: { value: null }, b: { value: null }, c: { value: null }, w: { value: this.weights } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform sampler2D a, b, c;
        uniform vec3 w;
        varying vec2 vUv;
        void main() { gl_FragColor = vec4(texture2D(a, vUv).rgb * w.x + texture2D(b, vUv).rgb * w.y + texture2D(c, vUv).rgb * w.z, 1.0); }`
    });
    const u = this.material.uniforms;
    [u.a.value, u.b.value, u.c.value] = this.bakes.map((t) => t.texture);
    this.quad = new FullScreenQuad(this.material);
    this.blend(0, 1, 0);
  }

  get texture(): THREE.Texture {
    return this.out.texture;
  }

  blend(day: number, golden: number, night: number): void {
    const w = this.weights;
    if (Math.abs(w.x - day) + Math.abs(w.y - golden) + Math.abs(w.z - night) < 0.012) return;
    w.set(day, golden, night);
    const previous = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.out);
    this.quad.render(this.renderer);
    this.renderer.setRenderTarget(previous);
  }

  dispose(): void {
    for (const b of this.bakes) b.dispose();
    this.out.dispose();
    this.material.dispose();
    this.quad.dispose();
  }
}

/* ------------------------------------------------------------------ */
/* Post-processing (high and ultra)                                    */
/* ------------------------------------------------------------------ */

/** Golden-hour film look, applied to linear HDR before the tone curve. */
const GRADE_SHADER = {
  name: 'GoldenHourGrade',
  uniforms: {
    tDiffuse: { value: null },
    tBloom: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uNight: { value: 0 },
    uSharpness: { value: 0 },
    /** Physical pixels of the image being graded. */
    uResolution: { value: new THREE.Vector2(1, 1) }
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse, tBloom;
    uniform float uTime, uNight, uSharpness;
    uniform vec2 uResolution;
    varying vec2 vUv;
    const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
    /** Reversible squeeze of HDR into 0..1, so a neon tube cannot dominate its neighbours' contrast. */
    vec3 squeeze(vec3 c) { c = max(c, vec3(0.0)); return c / (1.0 + max(c.r, max(c.g, c.b))); }
    vec3 unsqueeze(vec3 c) { return c / max(1.0 - max(c.r, max(c.g, c.b)), 1e-3); }
    /** Contrast-adaptive sharpening: full strength on soft texture, easing off where contrast is already hard. */
    vec3 sharpen(vec3 mid) {
      vec2 px = 1.0 / uResolution;
      vec3 e = sqrt(squeeze(mid));
      vec3 n = sqrt(squeeze(texture2D(tDiffuse, vUv + vec2(0.0, px.y)).rgb));
      vec3 s = sqrt(squeeze(texture2D(tDiffuse, vUv - vec2(0.0, px.y)).rgb));
      vec3 w = sqrt(squeeze(texture2D(tDiffuse, vUv - vec2(px.x, 0.0)).rgb));
      vec3 o = sqrt(squeeze(texture2D(tDiffuse, vUv + vec2(px.x, 0.0)).rgb));
      vec3 lo = min(e, min(min(n, s), min(w, o)));
      vec3 hi = max(e, max(max(n, s), max(w, o)));
      vec3 room = sqrt(clamp(min(lo, 1.0 - hi) / max(hi, vec3(1e-4)), 0.0, 1.0));
      // One weight for all channels keeps edges free of colour fringes
      float k = -dot(room, LUMA) / mix(8.0, 5.0, uSharpness) * smoothstep(0.0, 0.2, uSharpness);
      vec3 c = clamp((e + (n + s + w + o) * k) / (1.0 + 4.0 * k), 0.0, 0.998);
      return unsqueeze(c * c);
    }
    void main() {
      vec2 c = vUv - 0.5;
      float edge = dot(c, c);
      vec3 col = max(texture2D(tDiffuse, vUv).rgb, vec3(0.0));
      vec3 raw = col;
      if (uSharpness > 0.0) col = sharpen(col);
      // Lens fringe lives in the extreme corners only
      if (edge > 0.32) {
        vec2 shift = normalize(c) * 0.0012 * smoothstep(0.32, 0.5, edge);
        col.r = max(0.0, col.r + texture2D(tDiffuse, vUv + shift).r - raw.r);
        col.b = max(0.0, col.b + texture2D(tDiffuse, vUv - shift).b - raw.b);
      }
      col += texture2D(tBloom, vUv).rgb;
      // Gentle S-curve pivoting on middle grey
      col = 0.18 * pow(col / 0.18, vec3(1.075));
      float l = dot(col, LUMA);
      float hi = smoothstep(0.12, 0.95, l);
      col *= mix(mix(vec3(0.93, 1.0, 1.085), vec3(0.95, 0.97, 1.09), uNight), vec3(1.055, 1.0, 0.925), hi);
      col = max(mix(vec3(dot(col, LUMA)), col, 1.14), vec3(0.0));
      vec2 v = c * vec2(mix(1.0, uResolution.x / uResolution.y, 0.35), 1.0);
      col *= 1.0 - 0.2 * smoothstep(0.2, 0.75, dot(v, v) * 1.6);
      // One and a half display levels of noise, applied in perceptual space: hides banding, invisible as grain
      float n = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61.0, vec2(12.9898, 78.233))) * 43758.5453);
      col = max(sqrt(col) + (n - 0.5) * 0.006, vec3(0.0));
      col *= col;
      gl_FragColor = vec4(col, 1.0);
    }`
};

const BLUR_X = new THREE.Vector2(1, 0);
const BLUR_Y = new THREE.Vector2(0, 1);

/** Bloom whose blur chain is capped in size: the halo looks the same at any resolution and stays cheap at 4K. */
class CoastalBloomPass extends UnrealBloomPass {
  constructor() {
    super(new THREE.Vector2(256, 256), 0.24, 0.42, 0.92);
    // Ease in above the threshold and cap fireflies, so sunlit plaster near 1.0 never glows
    const high = this.materialHighPassFilter as THREE.ShaderMaterial;
    high.uniforms.smoothWidth.value = 0.75;
    high.fragmentShader = high.fragmentShader.replace(
      'float v = luminance( texel.xyz );',
      'texel.xyz = min( max( texel.xyz, 0.0 ), 12.0 ); // Luma alone starves saturated reds and blues (sirens, brake lamps, neon)\n float v = max( luminance( texel.xyz ), 0.42 * max( texel.r, texel.b ) );'
    );
  }

  override setSize(width: number, height: number): void {
    const k = Math.min(1, 1920 / Math.max(1, width));
    super.setSize(Math.max(64, Math.round(width * k)), Math.max(64, Math.round(height * k)));
  }

  /** The finished halo, for the grade to add. */
  get halo(): THREE.Texture {
    return this.renderTargetsHorizontal[0].texture;
  }

  /**
   * Same chain as the stock pass minus its last step. Blending back into the scene would
   * reopen the multisampled target and resolve it a second time, which costs more than
   * the whole blur on tile-based GPUs.
   */
  override render(renderer: THREE.WebGLRenderer, _write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget): void {
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    const draw = (material: THREE.Material, target: THREE.WebGLRenderTarget): void => {
      this.fsQuad.material = material;
      renderer.setRenderTarget(target);
      this.fsQuad.render(renderer);
    };
    const high = this.materialHighPassFilter as THREE.ShaderMaterial;
    high.uniforms.tDiffuse.value = read.texture;
    high.uniforms.luminosityThreshold.value = this.threshold;
    draw(high, this.renderTargetBright);
    let input = this.renderTargetBright;
    for (let i = 0; i < this.nMips; i++) {
      const blur = this.separableBlurMaterials[i];
      blur.uniforms.colorTexture.value = input.texture;
      blur.uniforms.direction.value = BLUR_X;
      draw(blur, this.renderTargetsHorizontal[i]);
      blur.uniforms.colorTexture.value = this.renderTargetsHorizontal[i].texture;
      blur.uniforms.direction.value = BLUR_Y;
      draw(blur, this.renderTargetsVertical[i]);
      input = this.renderTargetsVertical[i];
    }
    this.compositeMaterial.uniforms.bloomStrength.value = this.strength;
    this.compositeMaterial.uniforms.bloomRadius.value = this.radius;
    draw(this.compositeMaterial, this.renderTargetsHorizontal[0]);
    renderer.autoClear = autoClear;
  }

  override dispose(): void {
    super.dispose();
    // three r170 forgets this one
    this.materialHighPassFilter.dispose();
  }
}

/**
 * Tone curve and sRGB into an 8-bit target, then SMAA to the screen. SMAA finds edges by perceived contrast and
 * blends through a 2.2 gamma, so it has to work on the finished picture, never on linear HDR. The composer's own
 * buffers cannot hold that step: one is multisampled and both are floating point.
 */
class CrispOutputPass extends Pass {
  private readonly output = new OutputPass();
  private readonly smaa: SMAAPass;
  private readonly picture: THREE.WebGLRenderTarget;

  constructor(width: number, height: number) {
    super();
    // Swaps like OutputPass does (the default): two swaps a frame keep the scene in the multisampled target
    this.picture = new THREE.WebGLRenderTarget(width, height, { depthBuffer: false });
    this.smaa = new SMAAPass(width, height);
    // Edges and weights are fractions in 0..1; the stock half-float targets only waste bandwidth
    for (const t of [this.smaa.edgesRT, this.smaa.weightsRT]) t.texture.type = THREE.UnsignedByteType;
    this.smaa.renderToScreen = true;
  }

  override setSize(width: number, height: number): void {
    this.picture.setSize(width, height);
    this.smaa.setSize(width, height);
  }

  override render(renderer: THREE.WebGLRenderer, _write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget, dt: number, mask: boolean): void {
    this.output.render(renderer, this.picture, read, dt, mask);
    this.smaa.render(renderer, this.picture, this.picture, dt, mask);
  }

  override dispose(): void {
    this.output.dispose();
    this.smaa.dispose();
    this.picture.dispose();
  }
}

/** Scene -> bloom -> sharpen + grade -> ACES + sRGB (-> SMAA). Owns every render target it allocates. */
class PostPipeline {
  private readonly composer: EffectComposer;
  private readonly grade: ShaderPass;
  private readonly bloom: CoastalBloomPass;
  private readonly passes: Pass[];

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, width: number, height: number, tier: Tier) {
    const target = new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType });
    this.composer = new EffectComposer(renderer, target);
    this.composer.setPixelRatio(1);
    // Two swaps per frame: the scene always lands in target 2, so only that one pays for MSAA and depth
    const main = this.composer.renderTarget2;
    target.depthBuffer = false;
    main.samples = 4;
    main.resolveDepthBuffer = false;
    // Packed float: half the bandwidth of RGBA16F, and nothing here reads alpha. The graded image keeps full
    // half floats, or its dither would drown in the packed format's own steps.
    main.texture.format = THREE.RGBFormat;
    main.texture.internalFormat = 'R11F_G11F_B10F';
    this.bloom = new CoastalBloomPass();
    this.grade = new ShaderPass(GRADE_SHADER);
    this.grade.uniforms.tBloom.value = this.bloom.halo;
    this.grade.uniforms.uSharpness.value = tier.sharpness;
    this.passes = [new RenderPass(scene, camera), this.bloom, this.grade, tier.smaa ? new CrispOutputPass(width, height) : new OutputPass()];
    for (const pass of this.passes) this.composer.addPass(pass);
    this.setSize(width, height);
  }

  /** Where the scene pass lands; programs are specific to their target's colour space and sample count. */
  get sceneTarget(): THREE.WebGLRenderTarget {
    return this.composer.renderTarget2;
  }

  /** Physical pixels. */
  setSize(width: number, height: number): void {
    this.composer.setSize(width, height);
    (this.grade.uniforms.uResolution.value as THREE.Vector2).set(width, height);
  }

  /** Neon earns a wider, earlier halo than sunlit plaster may have. */
  setNight(level: number): void {
    this.bloom.strength = 0.24 + 0.2 * level;
    this.bloom.radius = 0.42 + 0.16 * level;
    this.bloom.threshold = 0.92 - 0.14 * level;
    this.grade.uniforms.uNight.value = level;
  }

  render(time: number): void {
    this.grade.uniforms.uTime.value = time;
    this.composer.render(0);
  }

  dispose(): void {
    for (const pass of this.passes) pass.dispose();
    this.composer.dispose();
  }
}

class WorldRenderer implements IWorldRenderer {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(60, 1, 0.12, 1600);
  private readonly lib = new MaterialLibrary();
  private readonly sun: THREE.DirectionalLight;
  private readonly fill: THREE.HemisphereLight;
  private readonly fog = new THREE.Fog(0xf4c08c, MOODS.city.fogNear, MOODS.city.fogFar);
  private readonly backdrop = new THREE.Color(0xf4c08c);
  private map: MapId | null = null;
  private readonly sky: ReturnType<typeof createSky>;
  private readonly reflections: Reflections;
  private readonly city: CityVisuals;
  private readonly entities: EntityLayer;
  private readonly vfx: VfxSystem;
  private readonly observer: ResizeObserver | null;
  private readonly lookAt = new THREE.Vector3();
  private readonly lightRight = new THREE.Vector3();
  private readonly picker = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly lightUp = new THREE.Vector3();
  private readonly shadowCentre = new THREE.Vector3();
  private readonly tint = new THREE.Color();
  /** The hour the sky was last painted for; negative forces a repaint. */
  private skyHour = -1;
  private readonly dirs = { sun: new THREE.Vector3().copy(SUN_DIR), moon: new THREE.Vector3(0, 1, 0), light: new THREE.Vector3().copy(SUN_DIR) };
  private readonly daylight: Daylight = {
    night: 0, gold: 1, glint: new THREE.Vector3().copy(SUN_DIR), glintColor: new THREE.Color(1, 0.76, 0.42),
    horizon: new THREE.Color(), zenith: new THREE.Color(), light: new THREE.Color(1, 1, 1)
  };
  private shadowExtent = 0;
  private clock = 0;
  private width = 1;
  private height = 1;
  private quality: Quality | null = null;
  private post: PostPipeline | null = null;
  private readonly hdrCapable: boolean;
  private disposed = false;
  private readonly governor = new ResolutionGovernor();
  /** Pixel ratio before the governor has its say. */
  private fullRatio = 1;
  private readonly onResize = (): void => this.fit();

  constructor(private readonly container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.hdrCapable = this.renderer.extensions.has('EXT_color_buffer_float');
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const canvas = this.renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.position = 'fixed';
    canvas.style.inset = '0';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.setAttribute('aria-label', 'SUNSET SYNDICATE 3D ビュー');
    container.appendChild(canvas);

    this.scene.fog = this.fog;
    this.scene.background = this.backdrop;
    this.reflections = new Reflections(this.renderer);
    this.scene.environment = this.reflections.texture;
    this.scene.environmentIntensity = 0.5;
    this.lib.environment = this.reflections.texture;

    this.sky = createSky();
    this.scene.add(this.sky);
    this.fill = new THREE.HemisphereLight(0xcfe6ff, 0xd9a066, 0.95);
    this.scene.add(this.fill);
    this.sun = new THREE.DirectionalLight(0xffdcaa, 3.5);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(QUALITY.ultra.shadowMap, QUALITY.ultra.shadowMap);
    this.sun.shadow.bias = -0.0002;
    this.sun.shadow.normalBias = 0.035;
    this.sun.shadow.camera.near = 10;
    this.sun.shadow.camera.far = 420;
    this.scene.add(this.sun, this.sun.target);
    this.aimLight(SUN_DIR);

    this.city = createCity(this.lib, SUN_DIR);
    this.scene.add(this.city.root, this.camera);
    this.entities = new EntityLayer(this.lib, this.camera);
    this.vfx = new VfxSystem();
    this.scene.add(this.entities.root, this.vfx.root);

    this.observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(this.onResize);
    this.observer?.observe(container);
    window.addEventListener('resize', this.onResize);
    this.fit();
  }

  private fit(): void {
    this.resize(this.container.clientWidth || window.innerWidth, this.container.clientHeight || window.innerHeight);
  }

  resize(width: number, height: number): void {
    if (this.disposed) return;
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    this.width = w;
    this.height = h;
    const tier = QUALITY[this.quality ?? 'high'];
    this.fullRatio = Math.min(Math.max(window.devicePixelRatio || 1, tier.minRatio), tier.maxRatio, Math.sqrt(tier.maxPixels / (w * h)));
    this.governor.reset();
    this.applyResolution();
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private applyResolution(): void {
    this.renderer.setPixelRatio(this.fullRatio * this.governor.scale);
    this.renderer.setSize(this.width, this.height, false);
    this.post?.setSize(this.renderer.domElement.width, this.renderer.domElement.height);
  }

  /** Builds or tears down the HDR pipeline; nothing of it stays allocated in standard quality. */
  private setQuality(quality: Quality): void {
    if (quality === this.quality) return;
    this.quality = quality;
    this.post?.dispose();
    this.post = null;
    const shadow = this.sun.shadow;
    const tier = QUALITY[quality];
    const size = tier.shadowMap;
    if (shadow.mapSize.x !== size) {
      shadow.mapSize.set(size, size);
      shadow.map?.dispose();
      shadow.map = null;
    }
    this.resize(this.width, this.height);
    if (tier.hdr && this.hdrCapable) {
      const { width, height } = this.renderer.domElement;
      this.post = new PostPipeline(this.renderer, this.scene, this.camera, width, height, tier);
    }
    const u = this.sky.material.uniforms;
    u.uGain.value = this.post ? HDR_SKY_GAIN : 1;
    u.uDisc.value = this.post ? 9 : 0;
    this.vfx.setHdr(this.post !== null);
    this.skyHour = -1;
  }

  /** Swaps the visible map together with its haze. */
  private enterMap(map: MapId): void {
    if (map === this.map) return;
    this.map = map;
    this.city.setMap(map);
    this.fog.near = MOODS[map].fogNear;
    this.fog.far = MOODS[map].fogFar;
    this.sky.visible = map !== 'casino';
    this.skyHour = -1;
  }

  /** Basis of the light's image plane, used to snap the shadow frustum to whole texels. */
  private aimLight(dir: THREE.Vector3): void {
    this.dirs.light.copy(dir);
    this.lightRight.crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize();
    this.lightUp.crossVectors(dir, this.lightRight).normalize();
  }

  /** Paints sky, haze, key light, fill, reflections and neon for an hour of the day. Runs only when the hour moved. */
  private paintSky(rawHour: number, map: MapId): void {
    const hour = ((rawHour % 24) + 24) % 24;
    // About a minute of game time per step: shadows glide instead of crawling along every texel
    if (Math.abs(hour - this.skyHour) < 0.02) return;
    this.skyHour = hour;
    const { sun, moon } = this.dirs;
    const hall = map === 'casino';
    let i = SKY_KEYS.findIndex((k) => k.hour > hour);
    if (i < 1) i = 1;
    const a = hall ? HALL : SKY_KEYS[i - 1];
    const b = hall ? HALL : SKY_KEYS[i];
    const f = hall ? 0 : (hour - a.hour) / (b.hour - a.hour);
    const k = f * f * (3 - 2 * f);
    const mix = (from: number, to: number): number => from + (to - from) * k;
    const mood = MOODS[map];

    const day = ((hour - SUNRISE) / (SUNSET - SUNRISE)) * Math.PI;
    sun.set(Math.cos(day) * 0.86, Math.sin(day), 0.42 + 0.26 * (1 - Math.max(0, Math.sin(day)))).normalize();
    const shift = (((hour - MOON_UP + 24) % 24) / (24 - MOON_UP + MOON_DOWN)) * Math.PI;
    moon.set(Math.cos(shift) * 0.7, 0.34 + Math.max(0, Math.sin(shift)) * 0.5, 0.62).normalize();
    const moonlit = hour >= MOON_UP || hour < MOON_DOWN;
    const key = new THREE.Vector3().copy(hall ? moon.set(0.18, 1, 0.26) : moonlit ? moon : sun);
    // A sun on the horizon would stretch shadows across the whole map
    key.y = Math.max(key.y, 0.24);
    this.aimLight(key.normalize());

    const u = this.sky.material.uniforms;
    const display = (target: THREE.Color, from: number, to: number): void => {
      target.setHex(from, THREE.LinearSRGBColorSpace).lerp(this.tint.setHex(to, THREE.LinearSRGBColorSpace), k);
    };
    display(u.uHorizon.value as THREE.Color, a.horizon, b.horizon);
    display(u.uMid.value as THREE.Color, a.mid, b.mid);
    display(u.uZenith.value as THREE.Color, a.zenith, b.zenith);
    (u.uSun.value as THREE.Vector3).copy(sun);
    (u.uMoon.value as THREE.Vector3).copy(moon);
    const night = mix(a.night, b.night);
    const gold = mix(a.gold, b.gold);
    u.uNight.value = clampUnit((night - 0.45) / 0.55);
    u.uGold.value = gold;

    // The haze takes the exact horizon colour, linearised like the sky shader does
    const gain = this.post ? HDR_SKY_GAIN : 1;
    this.fog.color.copy(u.uHorizon.value as THREE.Color).convertSRGBToLinear().multiplyScalar(gain);
    this.backdrop.copy(this.fog.color);

    this.sun.color.setHex(a.light).lerp(this.tint.setHex(b.light), k);
    this.sun.intensity = mix(a.power, b.power) * mood.sunPower;
    this.fill.color.setHex(a.skyFill).lerp(this.tint.setHex(b.skyFill), k);
    this.fill.groundColor.setHex(a.groundFill).lerp(this.tint.setHex(b.groundFill), k);
    this.fill.intensity = mix(a.fill, b.fill) * mood.fill;
    this.reflections.blend(mix(a.env[0], b.env[0]), mix(a.env[1], b.env[1]), mix(a.env[2], b.env[2]));
    this.renderer.toneMappingExposure = 1.02 + 0.12 * night;
    this.post?.setNight(night);
    this.lib.setNight(night);

    const d = this.daylight;
    d.night = night;
    d.gold = Math.min(1, gold);
    d.glint.copy(moonlit ? moon : sun);
    // Sun path fades with the light itself; the moon lays a thinner silver one
    if (moonlit) d.glintColor.setRGB(0.42, 0.52, 0.78);
    else d.glintColor.setRGB(1, 0.92 - 0.18 * d.gold, 0.76 - 0.36 * d.gold);
    d.glintColor.multiplyScalar(clampUnit(this.sun.intensity / (moonlit ? 0.6 : 1.4)));
    d.horizon.copy(u.uHorizon.value as THREE.Color).convertSRGBToLinear();
    d.zenith.copy(u.uZenith.value as THREE.Color).convertSRGBToLinear();
    d.light.setRGB(1, 1, 1).lerp(this.tint.setRGB(0.1, 0.14, 0.27), night);
    this.city.setDaylight(d);
  }

  /** Crisp shadows near the action in play; the whole city on the title orbit. */
  private updateSun(s: GameSnapshot): void {
    const title = s.phase === 'title';
    const mood = MOODS[s.currentMap];
    const extent = title ? mood.titleShadow : this.quality === 'ultra' ? mood.shadowTight : mood.shadow;
    if (extent !== this.shadowExtent) {
      this.shadowExtent = extent;
      const cam = this.sun.shadow.camera;
      cam.left = cam.bottom = -extent;
      cam.right = cam.top = extent;
      cam.updateProjectionMatrix();
    }
    const c = this.shadowCentre;
    if (title) c.set(mood.titleCentre[0], 0, mood.titleCentre[1]);
    else {
      // Bias the frustum toward where the camera is looking
      const { pos, lookAt } = s.camera;
      const dx = lookAt.x - pos.x;
      const dz = lookAt.z - pos.z;
      const len = Math.hypot(dx, dz) || 1;
      const lead = extent * 0.52;
      c.set(pos.x + (dx / len) * lead, 0, pos.z + (dz / len) * lead);
    }
    const texel = (extent * 2) / this.sun.shadow.mapSize.x;
    const r = c.dot(this.lightRight);
    const u = c.dot(this.lightUp);
    c.addScaledVector(this.lightRight, Math.round(r / texel) * texel - r);
    c.addScaledVector(this.lightUp, Math.round(u / texel) * texel - u);
    this.sun.target.position.copy(c);
    this.sun.position.copy(c).addScaledVector(this.dirs.light, 210);
  }

  update(snapshot: GameSnapshot, events: GameEvent[], dt: number): void {
    if (this.disposed) return;
    this.sync(snapshot, events, dt);
    if (this.post) this.post.render(this.clock);
    else this.renderer.render(this.scene, this.camera);
    this.renderOverlay();
  }

  /** Lettering that belongs to the interface but lives in the world: exact colours, on top of the finished frame. */
  private renderOverlay(): void {
    const { overlay } = this.entities;
    if (!overlay.children.some((o) => o.visible)) return;
    const { renderer } = this;
    const { autoClear, toneMapping } = renderer;
    renderer.autoClear = false;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setRenderTarget(null);
    renderer.render(overlay, this.camera);
    renderer.autoClear = autoClear;
    renderer.toneMapping = toneMapping;
  }

  /** Brings every layer in line with a snapshot without drawing it. */
  private sync(snapshot: GameSnapshot, events: GameEvent[], dt: number): void {
    const step = Math.min(0.1, Math.max(0, dt));
    const frozen = snapshot.phase === 'paused' || snapshot.phase === 'shop' || snapshot.phase === 'caught' || snapshot.phase === 'gameover';
    // The sea and palms keep breathing behind menus; actors and particles hold still.
    this.clock += step;
    const t = this.clock;
    const actorDt = frozen ? step * 0.0001 : step;

    // A settings file from another version may name a tier this build does not know
    const quality: Quality = snapshot.settings.graphicsQuality in QUALITY ? snapshot.settings.graphicsQuality : 'high';
    this.setQuality(quality);
    const { slowMs } = QUALITY[quality];
    if (slowMs !== null && this.governor.tick(performance.now(), this.fullRatio, slowMs)) this.applyResolution();
    this.enterMap(snapshot.currentMap);
    const { cameraShake, reduceMotion } = snapshot.settings;
    const rig = snapshot.camera;
    this.camera.position.set(rig.pos.x, rig.pos.y, rig.pos.z);
    this.lookAt.set(rig.lookAt.x, rig.lookAt.y, rig.lookAt.z);
    this.camera.lookAt(this.lookAt);
    if (rig.shake > 0.0005 && cameraShake && !reduceMotion) {
      const k = rig.shake * 0.05;
      this.camera.rotateX((Math.sin(t * 71) + Math.sin(t * 43.7)) * k);
      this.camera.rotateY((Math.sin(t * 63.1 + 1) + Math.sin(t * 37.3)) * k);
      this.camera.rotateZ(Math.sin(t * 54.9 + 2) * k * 0.7);
    }
    // The view model sits closer to the lens than anything the spring arm lets through
    const near = rig.isFirstPerson ? 0.05 : 0.12;
    if (Math.abs(this.camera.fov - rig.fov) > 0.01 || this.camera.near !== near) {
      this.camera.fov = rig.fov;
      this.camera.near = near;
      this.camera.updateProjectionMatrix();
    }
    this.camera.updateMatrixWorld();

    this.sky.position.copy(this.camera.position);
    this.sky.material.uniforms.uTime.value = t;
    this.paintSky(snapshot.time.hour, snapshot.currentMap);
    this.updateSun(snapshot);

    const title = snapshot.phase === 'title';
    this.city.update(t, this.camera.position, title ? rig.lookAt : snapshot.player.pos);
    this.city.updateGlass(snapshot.brokenGlassIds);
    this.city.updateNodes(snapshot, t, title ? undefined : snapshot.player.pos);
    this.city.updateLive(snapshot, events, t, actorDt);
    if (snapshot.currentMap === 'casino') this.city.updateCasino(snapshot.casino, snapshot.player.pos, t, actorDt);
    this.entities.update(snapshot, events, t, actorDt, this.daylight.night);
    this.vfx.update(snapshot, events, this.entities.muzzle, t, actorDt, this.height * this.renderer.getPixelRatio(), !frozen);
  }

  /** Which medal box or credit-eject button of the pachislot rows lies under the cursor. */
  pickCasinoObject(ndcX: number, ndcY: number): { kind: 'dolubako' | 'juggler_eject'; machineId: string } | null {
    if (this.disposed || this.map !== 'casino') return null;
    // Glints on the medals are points; the default reach of a metre would claim half the screen
    this.picker.params.Points.threshold = 0.01;
    this.picker.setFromCamera(this.pointer.set(ndcX, ndcY), this.camera);
    for (const hit of this.picker.intersectObjects(this.city.pickRoots, true)) {
      for (let o: THREE.Object3D | null = hit.object; o; o = o.parent) {
        const { pickKind, machineId } = o.userData;
        if (pickKind && machineId) return { kind: pickKind, machineId };
      }
    }
    return null;
  }

  /**
   * Readies a view behind a loading screen: the target map is dressed for the snapshot, its programs compile,
   * its textures reach the GPU and one frame is drawn, so the first visible frame has nothing left to wait for.
   */
  prepareView(snapshot: GameSnapshot): void {
    if (this.disposed) return;
    this.sync(snapshot, [], 0);
    const previous = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.post?.sceneTarget ?? null);
    this.renderer.compile(this.scene, this.camera);
    this.renderer.setRenderTarget(previous);
    const seen = new Set<THREE.Texture>();
    this.scene.traverseVisible((o) => {
      const material = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (!material) return;
      for (const m of Array.isArray(material) ? material : [material]) for (const value of Object.values(m)) {
        // Render targets and textures still waiting for their image have nothing to upload
        if (!(value instanceof THREE.Texture) || seen.has(value) || value.isRenderTargetTexture || !value.image) continue;
        seen.add(value);
        this.renderer.initTexture(value);
      }
    });
    this.update(snapshot, [], 0);
    this.governor.reset();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    window.removeEventListener('resize', this.onResize);
    this.observer?.disconnect();
    this.post?.dispose();
    this.post = null;
    this.entities.dispose();
    this.vfx.dispose();
    this.city.dispose();
    this.sky.geometry.dispose();
    this.sky.material.dispose();
    this.sun.shadow.map?.dispose();
    this.reflections.dispose();
    this.lib.dispose();
    this.scene.clear();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

export function createWorldRenderer(container: HTMLElement): IWorldRenderer {
  return new WorldRenderer(container);
}
