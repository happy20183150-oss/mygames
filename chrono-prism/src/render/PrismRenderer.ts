import {
  ACESFilmicToneMapping, AdditiveBlending, BackSide, BoxGeometry, BufferAttribute, BufferGeometry,
  Color, CylinderGeometry, DynamicDrawUsage, HalfFloatType, InstancedBufferAttribute, InstancedMesh,
  LineSegments, Material, Matrix4, Mesh, PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial,
  SRGBColorSpace, Vector2, WebGLRenderTarget, WebGLRenderer,
} from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ALL_CHANNELS, JUDGMENT_META } from '../shared/constants';
import type { IStageRenderer } from '../shared/contracts';
import { TEST_IDS } from '../shared/testids';
import type {
  AudioReactiveFrame, CameraFxMode, GameFeedbackEvent, InputChannel, Judgment, RenderNoteState,
  RenderSnapshot,
} from '../shared/types';
import { Centerpiece } from './centerpiece';
import { CanvasFallbackRenderer } from './fallback2d';
import {
  CHANNEL_COLOR, CHANNEL_X, HIGHWAY_HALF, HIGHWAY_LENGTH, LANE_WIDTH, NOTE_COLOR, RAIL_X, RAIL_Y,
  clamp, damp, readStageFocus,
} from './layout';
import { InstancePool, RingPool, SparkPool, crystalGeometry, ribbonGeometry, stageMaterial } from './pools';
import {
  CrystalNoteShader, CyberPostShader, EnergyRibbonShader, EqPillarShader, GlowQuadShader,
  HighwayGlassShader, HorizonPortalShader, JudgeBarShader, LaneColumnShader, RailGuideShader,
  SlamGateShader, WarpStarShader, WarpTunnelShader, createStageUniforms,
} from './shaders';

const L = HIGHWAY_LENGTH;
const PILLARS = 32;
const RAIL_TILT = 0.42;
/** Resolution multipliers walked through when the GPU cannot keep up. */
const QUALITY_STEPS = [1, 0.8, 0.64, 0.5] as const;

const linear = (hex: string): Color => new Color(hex);
const NOTE_COL = Object.fromEntries(ALL_CHANNELS.map((c) => [c, linear(CHANNEL_COLOR[c])])) as Record<InputChannel, Color>;
const JUDGE_COL = Object.fromEntries(
  Object.entries(JUDGMENT_META).map(([k, v]) => [k, linear(v.color)]),
) as Record<Judgment, Color>;
const MISSED = linear(NOTE_COLOR.missed);
const GOLD = linear(NOTE_COLOR.slam);
const WHITE = new Color(1, 1, 1);

const smooth = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

class WebGLStage implements IStageRenderer {
  private readonly renderer: WebGLRenderer;
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly post: ShaderPass;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(60, 16 / 9, 0.1, 420);
  private readonly u = createStageUniforms();
  private readonly uStretch = { value: 1 };

  private readonly taps: InstancePool;
  private readonly ribbons: InstancePool;
  private readonly slams: InstancePool;
  private readonly glows: InstancePool;
  private readonly sparks = new SparkPool(1400);
  private readonly rings = new RingPool(28);
  private readonly centerpiece: Centerpiece;
  private readonly pillarLevel: InstancedBufferAttribute;
  private readonly pillars: InstancedMesh;
  private readonly columns: Array<{ channel: InputChannel; level: { value: number } }> = [];
  private readonly railPress: Array<{ channel: InputChannel; level: { value: number } }> = [];
  private readonly railGroup: Mesh[] = [];

  private container: HTMLElement | null = null;
  private observer: ResizeObserver | null = null;
  private width = 0;
  private height = 0;
  private fx: CameraFxMode = 'full';
  private paletteReady = false;
  private readonly target = {
    primary: new Color(), secondary: new Color(), accent: new Color(), bg: new Color(), fog: new Color(),
  };
  private paletteKey = '';

  private time = 0;
  private stage = 0;
  private focus = 0.6;
  private speed = 10;
  private slamFlash = 0;
  private shake = 0;
  private tilt = 0;
  private roll = 0;
  private zoom = 0;
  private warp = 0;
  private sparkClock = 0;
  private readonly seen = new WeakSet<GameFeedbackEvent>();
  private readonly colA = new Color();
  private readonly mat = new Matrix4();

  // approach-speed estimate, so the beat grid scrolls exactly with the notes
  private trackedId = '';
  private trackedHead = 0;
  private trackedTime = 0;
  private approachRate = 1;

  private quality = 0;
  private lastFrameMs = 0;
  private slowMs = 0;
  private slowFrames = 0;
  private slowWindows = 0;
  private readonly bornMs = performance.now();

  constructor() {
    this.renderer = new WebGLRenderer({
      antialias: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
      alpha: false,
      stencil: false,
    });
    const r = this.renderer;
    r.outputColorSpace = SRGBColorSpace;
    r.toneMapping = ACESFilmicToneMapping;
    r.toneMappingExposure = 0.78;
    r.setClearColor(0x04060f, 1);
    const canvas = r.domElement;
    canvas.setAttribute('data-testid', TEST_IDS.gameCanvas);
    canvas.setAttribute('aria-hidden', 'true');
    Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block' });

    const software = this.isSoftwareGl();
    if (software) this.quality = 2;
    const target = new WebGLRenderTarget(16, 16, { type: HalfFloatType, samples: software ? 0 : 4 });
    this.composer = new EffectComposer(r, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new Vector2(16, 16), 0.42, 0.5, 0.62);
    this.composer.addPass(this.bloom);
    this.post = new ShaderPass(CyberPostShader);
    this.composer.addPass(this.post);
    this.composer.addPass(new OutputPass());

    // ------------------------------------------------------------- environment
    const s = this.u;
    const tunnelGeo = new CylinderGeometry(26, 26, 260, 64, 1, true);
    tunnelGeo.rotateX(Math.PI / 2);
    this.addMesh(tunnelGeo, stageMaterial(WarpTunnelShader, s, { side: BackSide }), 0, [0, 3, -110]);
    this.addMesh(new PlaneGeometry(120, 120), stageMaterial(HorizonPortalShader, s, { blending: AdditiveBlending }), 1, [0, 8, -170]);

    this.scene.add(this.createStars());
    this.centerpiece = new Centerpiece(s);
    this.scene.add(this.centerpiece.group);

    this.pillarLevel = new InstancedBufferAttribute(new Float32Array(PILLARS), 1);
    this.pillarLevel.setUsage(DynamicDrawUsage);
    const pillarGeo = new BoxGeometry(1, 1, 1);
    pillarGeo.setAttribute('aLevel', this.pillarLevel);
    this.pillars = new InstancedMesh(pillarGeo, stageMaterial(EqPillarShader, s, { depthWrite: true }), PILLARS);
    this.pillars.instanceMatrix.setUsage(DynamicDrawUsage);
    this.pillars.frustumCulled = false;
    this.pillars.renderOrder = 10;
    this.scene.add(this.pillars);

    // ----------------------------------------------------------------- highway
    const highway = new PlaneGeometry(HIGHWAY_HALF * 2, L + 8);
    highway.rotateX(-Math.PI / 2);
    this.addMesh(highway, stageMaterial(HighwayGlassShader, s), 30, [0, 0, -L / 2 + 4]);
    const judge = new PlaneGeometry(HIGHWAY_HALF * 2, 1.5);
    judge.rotateX(-Math.PI / 2);
    this.addMesh(judge, stageMaterial(JudgeBarShader, s), 34, [0, 0.015, 0]);

    for (const channel of ['railL', 'railR'] as const) {
      const side = channel === 'railL' ? -1 : 1;
      const level = { value: 0 };
      const geo = new PlaneGeometry(1.35, L + 6);
      geo.rotateX(-Math.PI / 2);
      geo.rotateZ(RAIL_TILT * side);
      const mesh = this.addMesh(
        geo,
        stageMaterial(RailGuideShader, { ...s, uTint: { value: NOTE_COL[channel] }, uPress: level }),
        31, [RAIL_X * side, RAIL_Y, -L / 2 + 3],
      );
      this.railGroup.push(mesh);
      this.railPress.push({ channel, level });
    }

    for (const channel of ALL_CHANNELS) {
      const level = { value: 0 };
      const rail = channel === 'railL' || channel === 'railR';
      const slam = channel === 'slam';
      const w = slam ? HIGHWAY_HALF * 2 : rail ? 1.2 : LANE_WIDTH * 0.96;
      const geo = new PlaneGeometry(w, slam ? 2.6 : 4.4);
      geo.translate(0, slam ? 1.3 : 2.2, 0);
      this.addMesh(
        geo,
        stageMaterial(LaneColumnShader, { uTint: { value: NOTE_COL[channel] }, uLevel: level }, { blending: AdditiveBlending }),
        50, [CHANNEL_X[channel], rail ? RAIL_Y : 0.02, -0.05],
      );
      this.columns.push({ channel, level });
    }

    // ------------------------------------------------------------------- notes
    this.ribbons = new InstancePool(ribbonGeometry(), stageMaterial(EnergyRibbonShader, s), 192, 40);
    this.glows = new InstancePool(
      new PlaneGeometry(1, 1), stageMaterial(GlowQuadShader, s, { blending: AdditiveBlending }), 320, 42,
    );
    this.slams = new InstancePool(
      crystalGeometry(HIGHWAY_HALF * 2 - 0.1, 0.34, 1.05, 0.16),
      stageMaterial(SlamGateShader, s, { depthWrite: true }), 64, 43,
    );
    this.taps = new InstancePool(
      crystalGeometry(LANE_WIDTH * 0.9, 0.4, 1.02, 0.15),
      stageMaterial(CrystalNoteShader, s, { depthWrite: true }), 640, 44,
    );
    this.scene.add(this.ribbons.mesh, this.glows.mesh, this.slams.mesh, this.taps.mesh, this.sparks.points, this.rings.mesh);
    this.camera.rotation.order = 'YXZ';
  }

  private isSoftwareGl(): boolean {
    const gl = this.renderer.getContext();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    return /swiftshader|llvmpipe|software|basic render/i.test(name);
  }

  private addMesh(geo: BufferGeometry, mat: ShaderMaterial, order: number, pos: [number, number, number]): Mesh {
    const mesh = new Mesh(geo, mat);
    mesh.position.set(...pos);
    mesh.renderOrder = order;
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    return mesh;
  }

  private createStars(): LineSegments {
    const count = 620;
    const pos = new Float32Array(count * 6);
    const tip = new Float32Array(count * 2);
    const seed = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 9.5 + Math.pow(Math.random(), 0.7) * 15;
      const x = Math.cos(a) * r;
      const y = 3 + Math.sin(a) * r;
      const z = Math.random() * 220;
      pos.set([x, y, z, x, y, z], i * 6);
      tip.set([0, 1], i * 2);
      const sd = Math.random();
      seed.set([sd, sd], i * 2);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('aTip', new BufferAttribute(tip, 1));
    g.setAttribute('aSeed', new BufferAttribute(seed, 1));
    const stars = new LineSegments(g, stageMaterial(WarpStarShader, { ...this.u, uStretch: this.uStretch }, { blending: AdditiveBlending }));
    stars.frustumCulled = false;
    stars.renderOrder = 5;
    return stars;
  }

  // ---------------------------------------------------------------- contract

  mount(container: HTMLElement): void {
    if (this.container === container) return;
    this.observer?.disconnect();
    this.container = container;
    container.appendChild(this.renderer.domElement);
    this.observer = new ResizeObserver(() => this.resize(container.clientWidth, container.clientHeight));
    this.observer.observe(container);
    this.resize(container.clientWidth, container.clientHeight);
  }

  resize(width: number, height: number): void {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.applySize();
  }

  private applySize(): void {
    const { width: w, height: h } = this;
    const ratio = Math.min(window.devicePixelRatio || 1, 2) * QUALITY_STEPS[this.quality];
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(w, h);
    (this.post.uniforms.uResolution.value as Vector2).set(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setCameraFx(mode: CameraFxMode): void {
    this.fx = mode;
  }

  getRendererBackend(): 'webgl' | 'canvas2d' {
    return 'webgl';
  }

  dispose(): void {
    this.observer?.disconnect();
    this.observer = null;
    this.scene.traverse((o) => {
      const m = o as Partial<Mesh>;
      m.geometry?.dispose();
      const mats: Material[] = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const x of mats) x.dispose();
      if (o instanceof InstancedMesh) o.dispose();
    });
    this.bloom.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
    this.container = null;
  }

  // ------------------------------------------------------------------- frame

  render(snap: RenderSnapshot, audio: AudioReactiveFrame, dtSec: number): void {
    const dt = clamp(Number.isFinite(dtSec) ? dtSec : 0.016, 0, 0.1);
    const frozen = snap.mode === 'paused';
    this.time += dt * (frozen ? 0.3 : 1);
    this.watchPerformance();
    this.updatePalette(snap, dt);
    this.updateUniforms(snap, audio, dt);
    if (!frozen) for (const ev of snap.events) this.consume(ev);
    this.updateChannels(snap, dt);
    this.updatePillars(audio);
    this.updateNotes(snap, dt);
    this.updateCamera(snap, audio, dt);
    this.sparks.update(this.time, this.renderer.domElement.height);
    this.rings.update(this.time);
    this.composer.render(dt);
  }

  private watchPerformance(): void {
    const now = performance.now();
    const ms = now - this.lastFrameMs;
    this.lastFrameMs = now;
    // start-up hitches (shader compiles, JIT) say nothing about sustained speed
    if (ms > 400 || document.hidden || now - this.bornMs < 2500) return;
    this.slowMs += ms;
    if (++this.slowFrames < 50) return;
    const avg = this.slowMs / this.slowFrames;
    this.slowMs = 0;
    this.slowFrames = 0;
    this.slowWindows = avg > 25 ? this.slowWindows + 1 : 0;
    if (this.slowWindows >= 2 && this.quality < QUALITY_STEPS.length - 1) {
      this.slowWindows = 0;
      this.quality++;
      this.applySize();
    }
  }

  private updatePalette(snap: RenderSnapshot, dt: number): void {
    const p = snap.palette;
    const t = this.target;
    const key = p.primary + p.secondary + p.accent + p.bgDeep + p.fogColor;
    if (key !== this.paletteKey) {
      this.paletteKey = key;
      t.primary.set(p.primary);
      t.secondary.set(p.secondary);
      t.accent.set(p.accent);
      t.bg.set(p.bgDeep);
      t.fog.set(p.fogColor);
    }
    const k = this.paletteReady ? damp(3.2, dt) : 1;
    this.paletteReady = true;
    this.u.uPrimary.value.lerp(t.primary, k);
    this.u.uSecondary.value.lerp(t.secondary, k);
    this.u.uAccent.value.lerp(t.accent, k);
    this.u.uBgDeep.value.lerp(t.bg, k);
    this.u.uFog.value.lerp(t.fog, k);
  }

  private updateUniforms(snap: RenderSnapshot, audio: AudioReactiveFrame, dt: number): void {
    const u = this.u;
    const onStage = snap.mode === 'playing' || snap.mode === 'paused';
    this.stage += ((onStage ? 1 : 0) - this.stage) * damp(2.6, dt);
    const phase = Number.isFinite(snap.beatPhase) ? snap.beatPhase : 0;
    const moving = snap.mode !== 'paused';

    u.uTime.value = this.time;
    u.uStage.value = this.stage;
    u.uBeatPhase.value = phase;
    u.uBeat.value += ((moving ? Math.pow(1 - phase, 2.6) : 0) - u.uBeat.value) * damp(40, dt);
    u.uBass.value = audio.bass;
    u.uEnergy.value = audio.energy;
    u.uOverdrive.value += ((snap.overdriveActive ? 1 : 0) - u.uOverdrive.value) * damp(4, dt);
    u.uSectionIntensity.value += (snap.sectionIntensity - u.uSectionIntensity.value) * damp(2, dt);
    u.uRails.value += ((snap.usesRails ? 1 : 0) * this.stage - u.uRails.value) * damp(3.5, dt);
    u.uHit.value *= 1 - damp(13, dt);
    this.slamFlash *= 1 - damp(6.5, dt);
    u.uSlam.value = this.slamFlash;

    const beatSec = 60 / clamp(snap.bpm || 120, 40, 400);
    u.uGridSpacing.value = clamp(beatSec * this.approachRate * L, 3, 80);

    const intensity = u.uSectionIntensity.value;
    const cruise = 9 + 5 * intensity;
    const race = 16 + 62 * intensity + 48 * u.uOverdrive.value + 90 * this.warp;
    const goal = !moving ? 1.2 : cruise + (race - cruise) * this.stage;
    this.speed += (goal - this.speed) * damp(moving ? 2.2 : 7, dt);
    u.uSpeed.value = this.speed;
    u.uTravel.value += this.speed * dt;
    this.uStretch.value = 0.5 + this.speed * (this.fx === 'static' ? 0.035 : 0.085);

    const reduce = this.fx === 'full' ? 1 : this.fx === 'reduced' ? 0.4 : 0.12;
    const pu = this.post.uniforms;
    pu.uTime.value = this.time;
    pu.uBass.value = audio.bass;
    pu.uSlamFlash.value = this.slamFlash * reduce;
    pu.uOverdrive.value = u.uOverdrive.value;
    pu.uMotion.value = reduce;
    (pu.uPrimary.value as Color).copy(u.uPrimary.value);
    (pu.uSecondary.value as Color).copy(u.uSecondary.value);
  }

  private consume(ev: GameFeedbackEvent): void {
    if (this.seen.has(ev)) return;
    this.seen.add(ev);
    const t = this.time;
    const ch = ev.channel ?? 'lane1';
    const x = CHANNEL_X[ch];
    const rail = ch === 'railL' || ch === 'railR';
    const y = rail ? RAIL_Y + 0.1 : 0.2;
    switch (ev.type) {
      case 'hit': {
        if (ch === 'slam') return; // handled by the dedicated slam event
        const top = ev.judgment === 'prism' || ev.judgment === 'perfect';
        this.colA.copy(NOTE_COL[ch]).lerp(JUDGE_COL[ev.judgment ?? 'prism'], top ? 0.3 : 0.65);
        this.sparks.emit(t, x, y, 0, this.colA, top ? 16 : 8, top ? 6.4 : 4, 1.3, 0.24, 0.5);
        this.rings.emit(t, x, rail ? RAIL_Y : 0.05, 0, this.colA, top ? 2.1 : 1.4, 0.34, rail);
        this.u.uHit.value = Math.min(1, this.u.uHit.value + (top ? 0.55 : 0.3));
        return;
      }
      case 'holdTick':
        this.sparks.emit(t, x, y, 0, NOTE_COL[ch], 4, 4.4, 1, 0.18, 0.42);
        return;
      case 'slam': {
        this.slamFlash = 1;
        this.shake = 1;
        this.u.uHit.value = 1;
        for (let i = 0; i < 9; i++) {
          this.sparks.emit(t, -HIGHWAY_HALF + (i + 0.5) * (HIGHWAY_HALF / 4.5), 0.3, 0, GOLD, 7, 8.5, 0.8, 0.3, 0.7);
        }
        this.rings.emit(t, 0, 0.06, 0, GOLD, 9, 0.6, false);
        this.rings.emit(t + 0.07, 0, 0.06, 0, this.u.uSecondary.value, 14, 0.75, false);
        this.rings.emit(t, 0, 0.6, -1, GOLD, 7.5, 0.5, true);
        return;
      }
      case 'miss':
        this.sparks.emit(t, x, y, 0, JUDGE_COL.miss, 5, 2.6, 1.2, 0.2, 0.4);
        return;
      case 'overdriveStart':
        this.shake = Math.max(this.shake, 0.7);
        this.slamFlash = Math.max(this.slamFlash, 0.7);
        for (let i = 0; i < 5; i++) {
          const c = i % 3 === 0 ? this.u.uPrimary.value : i % 3 === 1 ? this.u.uSecondary.value : this.u.uAccent.value;
          this.rings.emit(t + i * 0.09, 0, 2.5, -4 - i * 9, c, 15, 0.8, true);
        }
        for (let i = 0; i < 8; i++) {
          this.sparks.emit(t, (i - 3.5) * 1.5, 0.3, -1, i % 2 ? this.u.uPrimary.value : this.u.uSecondary.value, 16, 10, 1, 0.34, 1);
        }
        return;
      case 'sectionChange':
        this.rings.emit(t, 0, 3, -70, this.u.uAccent.value, 26, 1.3, true);
        this.rings.emit(t + 0.14, 0, 3, -50, this.u.uPrimary.value, 24, 1.2, true);
        return;
    }
  }

  private updateChannels(snap: RenderSnapshot, dt: number): void {
    const lanes = this.u.uLanes.value;
    for (const col of this.columns) {
      const { channel, level } = col;
      const flash = clamp(snap.channelPressFlash[channel] ?? 0, 0, 1);
      const held = snap.activeChannels[channel] ? 0.62 : 0;
      const goal = Math.max(flash, held) * this.stage;
      level.value += (goal - level.value) * damp(goal > level.value ? 60 : 12, dt);
    }
    const lv = (i: number): number => this.columns[i].level.value;
    lanes.set(lv(1), lv(2), lv(3), lv(4));
    this.railPress[0].level.value = lv(0);
    this.railPress[1].level.value = lv(5);
    const rails = this.u.uRails.value;
    for (const mesh of this.railGroup) {
      mesh.visible = rails > 0.004;
      mesh.position.y = RAIL_Y - (1 - rails) * 2.4;
    }
  }

  private updatePillars(audio: AudioReactiveFrame): void {
    const half = PILLARS / 2;
    for (let i = 0; i < PILLARS; i++) {
      const row = i % half;
      const side = i < half ? -1 : 1;
      // neighbouring bins left/right: visually symmetric, yet all 32 bins are on stage
      const bin = clamp(audio.fftBins[Math.min(31, row * 2 + (side < 0 ? 0 : 1))] || 0, 0, 1);
      const h = 1.1 + bin * 9.5 + this.u.uBeat.value * 0.35;
      this.mat.makeScale(0.95, h, 0.95);
      this.mat.setPosition(side * (11.2 + (row % 2) * 1.5), -3.2 + h / 2, -3 - row * 5.2);
      this.pillars.setMatrixAt(i, this.mat);
      this.pillarLevel.array[i] = bin;
    }
    this.pillars.instanceMatrix.needsUpdate = true;
    this.pillarLevel.needsUpdate = true;
  }

  // ------------------------------------------------------------------- notes

  private updateNotes(snap: RenderSnapshot, dt: number): void {
    const { taps, ribbons, slams, glows } = this;
    taps.begin();
    ribbons.begin();
    slams.begin();
    glows.begin();
    const notes = snap.visibleNotes;
    const shown = snap.mode === 'playing' || snap.mode === 'paused' ? this.stage : 0;
    if (shown > 0.05) {
      this.trackApproach(notes, snap.songTimeSec);
      this.sparkClock += dt;
      const sparkNow = this.sparkClock > 0.05 && snap.mode === 'playing';
      if (sparkNow) this.sparkClock = 0;
      for (let i = 0; i < notes.length; i++) {
        const n = notes[i];
        if (n.state === 'hit') continue;
        this.drawNote(n, shown, sparkNow);
        if (n.chordGroup !== undefined && n.kind !== 'slam' && n.state === 'upcoming') this.drawBridge(notes, i, shown);
      }
    }
    // rail receptors on the judgment plane
    const rails = this.u.uRails.value;
    if (rails > 0.02) {
      for (const r of this.railPress) {
        const side = r.channel === 'railL' ? -1 : 1;
        const y = RAIL_Y - (1 - rails) * 2.4 + 0.03;
        this.colA.copy(NOTE_COL[r.channel]).lerp(WHITE, 0.45);
        glows.add(RAIL_X * side, y, 0.02, 1.5, 0.34, 1, RAIL_TILT * side, this.colA, 0, rails * (0.75 + r.level.value * 0.8));
      }
    }
    taps.end();
    ribbons.end();
    slams.end();
    glows.end();
  }

  private trackApproach(notes: readonly RenderNoteState[], songTime: number): void {
    let next: RenderNoteState | null = null;
    for (const n of notes) {
      if (n.id === this.trackedId) {
        const span = songTime - this.trackedTime;
        if (span > 0.03) {
          const rate = (n.headProgress - this.trackedHead) / span;
          if (rate > 0.2 && rate < 8) this.approachRate = rate;
        } else if (span >= 0) {
          return; // keep measuring the same note over a longer baseline
        }
      }
      if (!next && n.state === 'upcoming' && n.headProgress < 0.8) next = n;
    }
    if (next) {
      this.trackedId = next.id;
      this.trackedHead = next.headProgress;
      this.trackedTime = songTime;
    }
  }

  private drawNote(n: RenderNoteState, shown: number, spark: boolean): void {
    const missed = n.state === 'missed';
    const holding = n.state === 'holding';
    const x = CHANNEL_X[n.channel];
    const head = holding ? 1 : n.headProgress;
    const z = (head - 1) * L;
    const past = missed ? clamp(1 - (n.headProgress - 1) / 0.16, 0, 1) * 0.55 : 1;
    const alpha = smooth(0, 0.09, n.headProgress) * past * shown;
    const color = missed ? MISSED : NOTE_COL[n.channel];
    const glow = n.accent ? 0.16 : 0;

    if (n.kind === 'slam') {
      this.slams.add(0, 0.02, z, 1, 1, 1, 0, color, glow, alpha);
      if (!missed) {
        this.glows.add(0, 1.15, z, HIGHWAY_HALF * 2, 2.1, 1, 0, GOLD, 1, alpha * 0.85);
      }
      return;
    }
    if (n.kind === 'tap') {
      this.taps.add(x, 0.03, z, 1, 1, 1, 0, color, glow, alpha);
      return;
    }

    const rail = n.kind === 'rail';
    const side = n.channel === 'railL' ? -1 : 1;
    const y = rail ? RAIL_Y + 0.05 : 0.045;
    const roll = rail ? RAIL_TILT * side : 0;
    const tail = clamp(n.tailProgress, 0, 1.12);
    const zTail = (tail - 1) * L;
    const len = z - zTail;
    if (len > 0.05) {
      const body = (missed ? past * 0.6 : 1) * shown;
      this.ribbons.add(x, y, z, rail ? 0.98 : LANE_WIDTH * 0.66, 1, len, roll, color, holding ? 0.75 + 0.25 * this.u.uBeat.value : 0, body);
      if (n.tailProgress > 0.02 && len > 1.2) {
        this.taps.add(x, y, zTail, rail ? 0.6 : 0.74, 0.6, 0.42, roll, color, 0, body * smooth(0, 0.08, n.tailProgress));
      }
    }
    if (holding) {
      if (tail < 1) {
        this.taps.add(x, y, 0, rail ? 0.66 : 0.84, 0.7, 0.62, roll, color, 0.5, shown);
        if (spark) this.sparks.emit(this.time, x, y + 0.15, 0, color, 2, 4.6, 0.9, 0.2, 0.4);
      }
    } else {
      this.taps.add(x, y, z, rail ? 0.72 : 1, rail ? 1.25 : 1, 1, roll, color, glow, alpha);
    }
  }

  /** Laser from this note to its nearest chord partner on the right. */
  private drawBridge(notes: readonly RenderNoteState[], i: number, shown: number): void {
    const n = notes[i];
    const x = CHANNEL_X[n.channel];
    let best: RenderNoteState | null = null;
    let bestX = Infinity;
    for (const m of notes) {
      if (m.chordGroup !== n.chordGroup || m.kind === 'slam' || m === n) continue;
      if (Math.abs(m.headProgress - n.headProgress) > 0.004) continue;
      const mx = CHANNEL_X[m.channel];
      if (mx > x && mx < bestX) {
        best = m;
        bestX = mx;
      }
    }
    if (!best) return;
    const y0 = n.kind === 'rail' ? RAIL_Y + 0.15 : 0.26;
    const y1 = best.kind === 'rail' ? RAIL_Y + 0.15 : 0.26;
    const dx = bestX - x;
    const dy = y1 - y0;
    this.colA.copy(NOTE_COL[n.channel]).lerp(NOTE_COL[best.channel], 0.5).lerp(WHITE, 0.35);
    this.glows.add(
      (x + bestX) / 2, (y0 + y1) / 2, (n.headProgress - 1) * L - 0.1,
      Math.hypot(dx, dy), 0.34, 1, Math.atan2(dy, dx), this.colA, 0, smooth(0.02, 0.15, n.headProgress) * shown * 0.85,
    );
  }

  // ------------------------------------------------------------------ camera

  private updateCamera(snap: RenderSnapshot, audio: AudioReactiveFrame, dt: number): void {
    const cam = this.camera;
    const s = this.stage * this.stage * (3 - 2 * this.stage);
    const active = this.fx === 'static' ? 0 : 1;
    // the snapshot's cameraTarget is already attenuated for 'reduced'
    const c = snap.cameraTarget;
    const k = damp(9, dt);
    this.tilt += (clamp(c.tiltRad || 0, -0.6, 0.6) * active - this.tilt) * k;
    this.roll += ((c.rollRad || 0) * active - this.roll) * k;
    this.zoom += (clamp(c.zoomOffset || 0, -1.5, 1.5) * active - this.zoom) * k;
    this.warp += (clamp(c.warpIntensity || 0, 0, 1) * active - this.warp) * damp(5, dt);
    this.shake *= 1 - damp(9, dt);

    const own = this.fx === 'full' ? 1 : this.fx === 'reduced' ? 0.3 : 0;
    const sway = own * (1 - s);
    const punch = own * s * this.u.uBeat.value * (0.03 + 0.09 * audio.bass) * (0.4 + 0.6 * snap.sectionIntensity);
    const jx = Math.sin(this.time * 91) * this.shake * 0.1 * own;
    const jy = Math.cos(this.time * 77) * this.shake * 0.08 * own;

    const mix = (a: number, b: number): number => a + (b - a) * s;
    const t = this.time;
    cam.position.set(
      mix(Math.sin(t * 0.21) * 0.9 * sway, this.tilt * 5) + jx,
      mix(3.5 + Math.sin(t * 0.27) * 0.3 * sway, 5.15 - this.zoom * 0.35) + jy,
      mix(10, 7.4 - this.zoom * 1.1) - punch * 2.2,
    );
    cam.rotation.set(
      mix(-0.035, -0.285 + this.zoom * 0.02),
      mix(Math.sin(t * 0.21) * 0.03 * sway, this.tilt * 0.55),
      mix(Math.sin(t * 0.13) * 0.02 * sway, -this.tilt * 0.7 + this.roll) + jx * 0.06,
    );
    const aspect = this.width / Math.max(1, this.height);
    const minForRails = (2 * Math.atan(0.8 / Math.max(0.3, aspect)) * 180) / Math.PI;
    const fov = clamp(Math.max(58, minForRails) + this.warp * 13 * s - punch * 9, 40, 115);
    if (Math.abs(fov - cam.fov) > 0.005) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }

    // centrepiece: hero on menus, distant beacon at the vanishing point while playing
    this.focus += (readStageFocus(this.container) - this.focus) * damp(3.5, dt);
    const g = this.centerpiece.group;
    const heroZ = -4;
    const halfW = Math.tan((58 * Math.PI) / 360) * (10 - heroZ) * aspect;
    g.position.set(
      mix((this.focus * 2 - 1) * halfW, 0),
      mix(3.75 + Math.sin(t * 0.8) * 0.16, 9),
      mix(heroZ, -150),
    );
    const hero = 2.65 * Math.min(1, aspect / 1.35);
    g.scale.setScalar(mix(hero, 7));
    this.centerpiece.update(t, this.u.uBeat.value, audio.energy, mix(1, 0.24), this.u.uPrimary.value, this.u.uSecondary.value, this.u.uAccent.value);
  }
}

/** Stage renderer: WebGL when available, otherwise the Canvas2D perspective stage. */
export class PrismRenderer implements IStageRenderer {
  private readonly impl: IStageRenderer;

  constructor(options: { forceCanvas2d?: boolean } = {}) {
    let impl: IStageRenderer | null = null;
    if (!options.forceCanvas2d) {
      try {
        impl = new WebGLStage();
      } catch (err) {
        console.warn('[PrismRenderer] WebGL unavailable, using the Canvas2D stage.', err);
      }
    }
    this.impl = impl ?? new CanvasFallbackRenderer();
  }

  mount(container: HTMLElement): void {
    this.impl.mount(container);
  }
  resize(width: number, height: number): void {
    this.impl.resize(width, height);
  }
  render(snapshot: RenderSnapshot, audio: AudioReactiveFrame, dtSec: number): void {
    this.impl.render(snapshot, audio, dtSec);
  }
  setCameraFx(mode: CameraFxMode): void {
    this.impl.setCameraFx(mode);
  }
  getRendererBackend(): 'webgl' | 'canvas2d' {
    return this.impl.getRendererBackend();
  }
  dispose(): void {
    this.impl.dispose();
  }
}

export default PrismRenderer;
