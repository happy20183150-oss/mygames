import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { GameEvent, GameSettings, GameSnapshot, IWorldRenderer, MapId } from '../types/contracts';
import { CityVisuals, createCity } from './cityBuilder';
import { EntityLayer } from './entityMeshes';
import { MaterialLibrary } from './materials';
import { VfxSystem } from './vfxSystem';

/** Late-afternoon sun hanging over the bay to the south-west. */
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

/** Per-quality budget. `maxPixels` keeps 4K/5K displays from quadrupling the shading bill. */
const QUALITY: Record<Quality, { pixelRatio: number; maxPixels: number; shadowMap: number }> = {
  high: { pixelRatio: 2, maxPixels: 4.2e6, shadowMap: 4096 },
  standard: { pixelRatio: 1.25, maxPixels: 2.4e6, shadowMap: 2048 }
};

/**
 * Trades resolution for frame rate on GPUs that cannot keep up. Judges the median of
 * a window of real frame intervals, so hitches do not count, and takes a step back
 * when rendering fewer pixels did not help (a 30 Hz display, or a busy CPU).
 */
class ResolutionGovernor {
  private static readonly WINDOW = 48;
  private static readonly WARMUP = 60;
  private static readonly SLOW_MS = 18.5;
  private static readonly FLOOR = 0.8;
  scale = 1;
  private samples: number[] = [];
  private skip = ResolutionGovernor.WARMUP;
  private last = 0;
  private before: { scale: number; ms: number } | null = null;
  private settled = false;

  /** Call when the canvas or quality changes: the old measurements no longer apply. */
  reset(): void {
    this.scale = 1;
    this.settled = false;
    this.before = null;
    this.rest();
  }

  private rest(): void {
    this.samples.length = 0;
    this.skip = ResolutionGovernor.WARMUP;
  }

  /** Feeds one frame. `ratio` is the pixel ratio at full scale. Returns true when `scale` changed. */
  tick(now: number, ratio: number): boolean {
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
    if (this.before && median > this.before.ms * 0.94) {
      this.scale = this.before.scale;
      this.settled = true;
      return true;
    }
    const floor = Math.min(1, (ResolutionGovernor.FLOOR * Math.min(1, ratio)) / ratio);
    if (median <= ResolutionGovernor.SLOW_MS || this.scale <= floor + 0.01) {
      this.before = null;
      return false;
    }
    this.before = { scale: this.scale, ms: median };
    this.scale = Math.max(floor, this.scale * Math.max(0.72, Math.sqrt(16 / median)));
    return true;
  }
}
/** Lifts sky and haze in the HDR path so they survive the filmic curve as bright as in the direct path. */
const HDR_SKY_GAIN = 1.3;

/** Atmosphere per map: hazy bay air downtown, clearer and warmer light up on the desert hill. */
interface Mood {
  horizon: number;
  mid: number;
  zenith: number;
  fogNear: number;
  fogFar: number;
  sun: number;
  sunPower: number;
  skyFill: number;
  groundFill: number;
  fill: number;
  /** Half-width of the shadow frustum in play / on the title orbit. */
  shadow: number;
  titleShadow: number;
  titleCentre: [number, number];
}
const MOODS: Record<MapId, Mood> = {
  city: {
    horizon: 0xf4c08c, mid: 0x93cbe0, zenith: 0x2f83c8, fogNear: 150, fogFar: 760,
    sun: 0xffdcaa, sunPower: 3.5, skyFill: 0xcfe6ff, groundFill: 0xd9a066, fill: 0.95,
    shadow: 66, titleShadow: 150, titleCentre: [0, -12]
  },
  home: {
    horizon: 0xf6bd88, mid: 0xa3cbdc, zenith: 0x3d88c6, fogNear: 90, fogFar: 620,
    sun: 0xffd299, sunPower: 3.7, skyFill: 0xe0e6f2, groundFill: 0xe0a062, fill: 1.05,
    shadow: 30, titleShadow: 34, titleCentre: [0, 0]
  }
};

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
      uHorizon: { value: raw(MOODS.city.horizon) },
      uMid: { value: raw(MOODS.city.mid) },
      uZenith: { value: raw(MOODS.city.zenith) },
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
      uniform vec3 uSun, uHorizon, uMid, uZenith;
      uniform float uTime, uGain, uDisc;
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
      void main() {
        vec3 d = normalize(vDir);
        float h = max(d.y, 0.0);
        vec3 col = mix(uHorizon, uMid, smoothstep(0.015, 0.26, h));
        col = mix(col, uZenith, smoothstep(0.2, 0.85, h));
        float sd = max(dot(d, uSun), 0.0);
        col += vec3(1.0, 0.72, 0.38) * (pow(sd, 7.0) * 0.24 + pow(sd, 70.0) * 0.4);
        float disc = smoothstep(0.9988, 0.9994, sd);
        col += vec3(1.0, 0.95, 0.8) * disc;
        // Peach-pink belt hugging the horizon
        col = mix(col, vec3(1.0, 0.66, 0.58), 0.5 * smoothstep(0.02, 0.07, h) * smoothstep(0.26, 0.09, h));
        vec2 cp = d.xz / (h + 0.16);
        float c = smoothstep(0.52, 0.82, fbm(cp * vec2(0.9, 1.9) + uTime * 0.006));
        vec3 cloud = mix(vec3(1.0, 0.93, 0.84), vec3(1.0, 0.86, 0.68), sd);
        col = mix(col, cloud, c * 0.6 * smoothstep(0.03, 0.22, h));
        col = min(col, vec3(1.0));
        vec3 lin = mix(col / 12.92, pow((col + 0.055) / 1.055, vec3(2.4)), step(0.04045, col)) * uGain;
        lin += vec3(1.0, 0.82, 0.55) * disc * uDisc;
        gl_FragColor = vec4(lin, 1.0);
        #include <colorspace_fragment>
      }`
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(900, 40, 24), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}

/**
 * Golden-hour surroundings baked once into a PMREM: sunset gradient, hot sun disc, bay glitter to
 * the south and a lit / backlit skyline, so lacquer, chrome and storefront glass have real shapes to catch.
 */
function createEnvironment(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const envScene = new THREE.Scene();
  const geo = new THREE.SphereGeometry(40, 48, 32);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { uSun: { value: SUN_DIR.clone() } },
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

/* ------------------------------------------------------------------ */
/* Post-processing (high quality only)                                 */
/* ------------------------------------------------------------------ */

/** Golden-hour film look, applied to linear HDR before the tone curve. */
const GRADE_SHADER = {
  name: 'GoldenHourGrade',
  uniforms: {
    tDiffuse: { value: null },
    tBloom: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uAspect: { value: 1 }
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse, tBloom;
    uniform float uTime, uAspect;
    varying vec2 vUv;
    const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
    void main() {
      vec2 c = vUv - 0.5;
      float edge = dot(c, c);
      // Lens softness only toward the corners; the centre stays pixel sharp
      vec2 shift = c * edge * 0.0045;
      vec3 col = vec3(texture2D(tDiffuse, vUv + shift).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - shift).b);
      col = max(col, vec3(0.0)) + texture2D(tBloom, vUv).rgb;
      // Gentle S-curve pivoting on middle grey
      col = 0.18 * pow(col / 0.18, vec3(1.075));
      float l = dot(col, LUMA);
      float hi = smoothstep(0.12, 0.95, l);
      col *= mix(vec3(0.93, 1.0, 1.085), vec3(1.055, 1.0, 0.925), hi);
      col = max(mix(vec3(dot(col, LUMA)), col, 1.14), vec3(0.0));
      vec2 v = c * vec2(mix(1.0, uAspect, 0.35), 1.0);
      col *= 1.0 - 0.2 * smoothstep(0.2, 0.75, dot(v, v) * 1.6);
      // Fine grain hides banding in the sky gradient
      float n = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61.0, vec2(12.9898, 78.233))) * 43758.5453);
      col *= 1.0 + (n - 0.5) * 0.014;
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

/** Scene -> bloom -> grade -> ACES + sRGB. Owns every render target it allocates. */
class PostPipeline {
  private readonly composer: EffectComposer;
  private readonly grade: ShaderPass;
  private readonly passes: { dispose(): void }[];

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, width: number, height: number) {
    const target = new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType });
    this.composer = new EffectComposer(renderer, target);
    this.composer.setPixelRatio(1);
    // Two swaps per frame: the scene always lands in target 2, so only that one pays for MSAA and depth
    target.depthBuffer = false;
    // Packed float: half the bandwidth of RGBA16F, and nothing here reads alpha
    for (const t of [this.composer.renderTarget1, this.composer.renderTarget2]) {
      t.texture.format = THREE.RGBFormat;
      t.texture.internalFormat = 'R11F_G11F_B10F';
      t.resolveDepthBuffer = false;
    }
    const bloom = new CoastalBloomPass();
    const scenePass = new RenderPass(scene, camera);
    this.grade = new ShaderPass(GRADE_SHADER);
    this.grade.uniforms.tBloom.value = bloom.halo;
    const output = new OutputPass();
    this.passes = [scenePass, bloom, this.grade, output];
    for (const pass of [scenePass, bloom, this.grade, output]) this.composer.addPass(pass);
    this.setSize(width, height);
  }

  /** Physical pixels. */
  setSize(width: number, height: number): void {
    const samples = width * height > 2.6e6 ? 2 : 4;
    const main = this.composer.renderTarget2;
    if (main.samples !== samples) {
      main.dispose();
      main.samples = samples;
    }
    this.composer.setSize(width, height);
    this.grade.uniforms.uAspect.value = width / height;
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
  private readonly fog = new THREE.Fog(MOODS.city.horizon, MOODS.city.fogNear, MOODS.city.fogFar);
  private readonly backdrop = new THREE.Color(MOODS.city.horizon);
  private map: MapId | null = null;
  private readonly sky: ReturnType<typeof createSky>;
  private readonly environment: THREE.WebGLRenderTarget;
  private readonly city: CityVisuals;
  private readonly entities: EntityLayer;
  private readonly vfx: VfxSystem;
  private readonly observer: ResizeObserver | null;
  private readonly lookAt = new THREE.Vector3();
  private readonly lightRight = new THREE.Vector3();
  private readonly lightUp = new THREE.Vector3();
  private readonly shadowCentre = new THREE.Vector3();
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
    canvas.setAttribute('aria-label', 'ROB RUN 3D ビュー');
    container.appendChild(canvas);

    this.scene.fog = this.fog;
    this.scene.background = this.backdrop;
    this.environment = createEnvironment(this.renderer);
    this.scene.environment = this.environment.texture;
    this.scene.environmentIntensity = 0.5;
    this.lib.environment = this.environment.texture;

    this.sky = createSky();
    this.scene.add(this.sky);
    this.fill = new THREE.HemisphereLight(0xcfe6ff, 0xd9a066, 0.95);
    this.scene.add(this.fill);
    this.sun = new THREE.DirectionalLight(0xffdcaa, 3.5);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(QUALITY.high.shadowMap, QUALITY.high.shadowMap);
    this.sun.shadow.bias = -0.0002;
    this.sun.shadow.normalBias = 0.035;
    this.sun.shadow.camera.near = 10;
    this.sun.shadow.camera.far = 420;
    this.scene.add(this.sun, this.sun.target);
    // Basis of the light's image plane, used to snap the shadow frustum to whole texels
    this.lightRight.crossVectors(new THREE.Vector3(0, 1, 0), SUN_DIR).normalize();
    this.lightUp.crossVectors(SUN_DIR, this.lightRight).normalize();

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
    const budget = QUALITY[this.quality ?? 'high'];
    this.fullRatio = Math.min(window.devicePixelRatio || 1, budget.pixelRatio, Math.sqrt(budget.maxPixels / (w * h)));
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
    const size = QUALITY[quality].shadowMap;
    if (shadow.mapSize.x !== size) {
      shadow.mapSize.set(size, size);
      shadow.map?.dispose();
      shadow.map = null;
    }
    this.resize(this.width, this.height);
    if (quality === 'high' && this.hdrCapable) {
      const { width, height } = this.renderer.domElement;
      this.post = new PostPipeline(this.renderer, this.scene, this.camera, width, height);
    }
    const u = this.sky.material.uniforms;
    u.uGain.value = this.post ? HDR_SKY_GAIN : 1;
    u.uDisc.value = this.post ? 9 : 0;
    this.vfx.setHdr(this.post !== null);
    if (this.map) this.tintHaze(this.map);
  }

  private tintHaze(map: MapId): void {
    const gain = this.post ? HDR_SKY_GAIN : 1;
    this.fog.color.setHex(MOODS[map].horizon).multiplyScalar(gain);
    this.backdrop.copy(this.fog.color);
  }

  /** Swaps the visible map together with its light, haze and sky colours. */
  private enterMap(map: MapId): void {
    if (map === this.map) return;
    this.map = map;
    const m = MOODS[map];
    this.city.setMap(map);
    this.tintHaze(map);
    this.fog.near = m.fogNear;
    this.fog.far = m.fogFar;
    this.sun.color.setHex(m.sun);
    this.sun.intensity = m.sunPower;
    this.fill.color.setHex(m.skyFill);
    this.fill.groundColor.setHex(m.groundFill);
    this.fill.intensity = m.fill;
    const u = this.sky.material.uniforms;
    for (const [name, hex] of [['uHorizon', m.horizon], ['uMid', m.mid], ['uZenith', m.zenith]] as const) {
      (u[name].value as THREE.Color).setHex(hex, THREE.LinearSRGBColorSpace);
    }
  }

  /** Crisp shadows near the action in play; the whole city on the title orbit. */
  private updateSun(s: GameSnapshot): void {
    const title = s.phase === 'title';
    const mood = MOODS[s.currentMap];
    const extent = title ? mood.titleShadow : mood.shadow;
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
    this.sun.position.copy(c).addScaledVector(SUN_DIR, 210);
  }

  update(snapshot: GameSnapshot, events: GameEvent[], dt: number): void {
    if (this.disposed) return;
    const step = Math.min(0.1, Math.max(0, dt));
    const frozen = snapshot.phase === 'paused' || snapshot.phase === 'shop' || snapshot.phase === 'caught' || snapshot.phase === 'gameover';
    // The sea and palms keep breathing behind menus; actors and particles hold still.
    this.clock += step;
    const t = this.clock;
    const actorDt = frozen ? step * 0.0001 : step;

    this.setQuality(snapshot.settings.graphicsQuality === 'standard' ? 'standard' : 'high');
    if (this.governor.tick(performance.now(), this.fullRatio)) this.applyResolution();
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
    this.updateSun(snapshot);

    const title = snapshot.phase === 'title';
    this.city.update(t, this.camera.position, title ? rig.lookAt : snapshot.player.pos);
    this.city.updateGlass(snapshot.brokenGlassIds);
    this.city.updateNodes(snapshot, t, title ? undefined : snapshot.player.pos);
    this.entities.update(snapshot, events, t, actorDt);
    this.vfx.update(snapshot, events, this.entities.muzzle, t, actorDt, this.height * this.renderer.getPixelRatio(), !frozen);

    if (this.post) this.post.render(t);
    else this.renderer.render(this.scene, this.camera);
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
    this.environment.dispose();
    this.lib.dispose();
    this.scene.clear();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

export function createWorldRenderer(container: HTMLElement): IWorldRenderer {
  return new WorldRenderer(container);
}
