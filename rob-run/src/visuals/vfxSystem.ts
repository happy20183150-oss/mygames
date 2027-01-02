import * as THREE from 'three';
import { CITY_LAYOUT } from '../world/cityLayout';
import type { GameEvent, GameSnapshot, LootRarity, MapId, PlayerState, SmokeCloudState, Vec3 } from '../types/contracts';
import { CASINO_SPOTS, breakerMount } from './cityBuilder';
import { clamp01, damp } from './materials';

/* ------------------------------------------------------------------ */
/* Point-sprite particles                                              */
/* ------------------------------------------------------------------ */

interface Emit {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  size: number;
  grow?: number;
  color: number;
  alpha?: number;
  gravity?: number;
  drag?: number;
}

const tmpColor = new THREE.Color();

class ParticleCloud {
  readonly points: THREE.Points;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private readonly size: Float32Array;
  private readonly vel: Float32Array;
  /** life, maxLife, gravity, drag, baseSize, grow, alpha */
  private readonly data: Float32Array;
  private head = 0;
  private live = 0;
  private readonly geo = new THREE.BufferGeometry();
  readonly material: THREE.ShaderMaterial;

  constructor(private readonly capacity: number, blending: THREE.Blending) {
    this.pos = new Float32Array(capacity * 3);
    this.col = new Float32Array(capacity * 4);
    this.size = new Float32Array(capacity);
    this.vel = new Float32Array(capacity * 3);
    this.data = new Float32Array(capacity * 7);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending,
      uniforms: { uScale: { value: 600 }, uGain: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute vec4 aColor;
        attribute float aSize;
        uniform float uScale;
        varying vec4 vColor;
        void main() {
          vColor = aColor;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = aSize > 0.0 ? clamp(aSize * uScale / max(0.1, -mv.z), 1.0, 420.0) : 0.0;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uGain;
        varying vec4 vColor;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = smoothstep(1.0, 0.1, d);
          if (a * vColor.a < 0.004) discard;
          gl_FragColor = vec4(vColor.rgb * uGain, vColor.a * a);
          #include <colorspace_fragment>
        }`
    });
    this.points = new THREE.Points(this.geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
  }

  emit(e: Emit): void {
    const i = this.head;
    this.head = (this.head + 1) % this.capacity;
    this.pos.set([e.x, e.y, e.z], i * 3);
    this.vel.set([e.vx, e.vy, e.vz], i * 3);
    tmpColor.setHex(e.color);
    this.col.set([tmpColor.r, tmpColor.g, tmpColor.b, e.alpha ?? 1], i * 4);
    this.data.set([e.life, e.life, e.gravity ?? 0, e.drag ?? 0, e.size, e.grow ?? 0, e.alpha ?? 1], i * 7);
    this.size[i] = e.size;
    this.live = Math.max(this.live, 1);
  }

  update(dt: number): void {
    if (this.live === 0) return;
    let live = 0;
    for (let i = 0; i < this.capacity; i++) {
      const d = i * 7;
      if (this.data[d] <= 0) continue;
      this.data[d] -= dt;
      const left = this.data[d];
      if (left <= 0) {
        this.size[i] = 0;
        this.col[i * 4 + 3] = 0;
        continue;
      }
      live++;
      const k = i * 3;
      const drag = Math.exp(-this.data[d + 3] * dt);
      this.vel[k] *= drag;
      this.vel[k + 1] = this.vel[k + 1] * drag - this.data[d + 2] * dt;
      this.vel[k + 2] *= drag;
      this.pos[k] += this.vel[k] * dt;
      this.pos[k + 1] += this.vel[k + 1] * dt;
      this.pos[k + 2] += this.vel[k + 2] * dt;
      if (this.pos[k + 1] < 0.03 && this.data[d + 2] > 0) {
        this.pos[k + 1] = 0.03;
        this.vel[k + 1] *= -0.35;
        this.vel[k] *= 0.6;
        this.vel[k + 2] *= 0.6;
      }
      const f = left / this.data[d + 1];
      this.size[i] = this.data[d + 4] + this.data[d + 5] * (1 - f);
      this.col[i * 4 + 3] = this.data[d + 6] * Math.min(1, f * 1.8);
    }
    this.live = live;
    this.geo.getAttribute('position').needsUpdate = true;
    this.geo.getAttribute('aColor').needsUpdate = true;
    this.geo.getAttribute('aSize').needsUpdate = true;
  }

  clear(): void {
    this.data.fill(0);
    this.size.fill(0);
    this.live = 0;
    this.geo.getAttribute('aSize').needsUpdate = true;
  }

  dispose(): void {
    this.geo.dispose();
    this.material.dispose();
  }
}

/* ------------------------------------------------------------------ */
/* Tumbling flakes: glass shards, banknotes, confetti                  */
/* ------------------------------------------------------------------ */

interface Flake {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  spin: THREE.Vector3;
  scale: THREE.Vector3;
  life: number;
  max: number;
  gravity: number;
  drag: number;
  floor: number;
}

class FlakePool {
  readonly mesh: THREE.InstancedMesh;
  private readonly flakes: Flake[] = [];
  private head = 0;
  private live = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly zero = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(private readonly capacity: number, geo: THREE.BufferGeometry, private readonly mat: THREE.Material) {
    this.mesh = new THREE.InstancedMesh(geo, mat, capacity);
    this.mesh.frustumCulled = false;
    for (let i = 0; i < capacity; i++) {
      this.flakes.push({ pos: new THREE.Vector3(), vel: new THREE.Vector3(), rot: new THREE.Euler(), spin: new THREE.Vector3(), scale: new THREE.Vector3(), life: 0, max: 1, gravity: 9, drag: 0, floor: 0.09 });
      this.mesh.setMatrixAt(i, this.zero);
      this.mesh.setColorAt(i, tmpColor.setHex(0xffffff));
    }
  }

  emit(p: Vec3, vx: number, vy: number, vz: number, w: number, h: number, color: number, life: number, gravity: number, drag: number, floor = 0.09): void {
    const f = this.flakes[this.head];
    f.pos.set(p.x, p.y, p.z);
    f.vel.set(vx, vy, vz);
    f.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    f.spin.set((Math.random() - 0.5) * 18, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 18);
    f.scale.set(w, h, 1);
    f.life = f.max = life;
    f.gravity = gravity;
    f.drag = drag;
    f.floor = floor;
    this.mesh.setColorAt(this.head, tmpColor.setHex(color));
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.head = (this.head + 1) % this.capacity;
    this.live = Math.max(1, this.live);
  }

  update(dt: number): void {
    if (this.live === 0) return;
    let live = 0;
    this.flakes.forEach((f, i) => {
      if (f.life <= 0) return;
      f.life -= dt;
      if (f.life <= 0) {
        this.mesh.setMatrixAt(i, this.zero);
        return;
      }
      live++;
      f.vel.multiplyScalar(Math.exp(-f.drag * dt));
      f.vel.y -= f.gravity * dt;
      f.pos.addScaledVector(f.vel, dt);
      if (f.pos.y < f.floor) {
        f.pos.y = f.floor;
        f.vel.set(f.vel.x * 0.5, Math.abs(f.vel.y) * 0.22, f.vel.z * 0.5);
        f.spin.multiplyScalar(0.4);
      }
      f.rot.x += f.spin.x * dt;
      f.rot.y += f.spin.y * dt;
      f.rot.z += f.spin.z * dt;
      const k = Math.min(1, (f.life / f.max) * 3);
      this.m.compose(f.pos, this.q.setFromEuler(f.rot), this.s.copy(f.scale).multiplyScalar(k));
      this.mesh.setMatrixAt(i, this.m);
    });
    this.live = live;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear(): void {
    this.flakes.forEach((f, i) => {
      f.life = 0;
      this.mesh.setMatrixAt(i, this.zero);
    });
    this.live = 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mat.dispose();
    this.mesh.dispose();
  }
}

/* ------------------------------------------------------------------ */
/* Volumetric smoke screens                                            */
/* ------------------------------------------------------------------ */

const PUFFS = 56;
const MAX_CLOUDS = 6;

/** Layered soft billboards filling each active cloud's radius; one instanced draw for all of them. */
class SmokeVolume {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly place = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * MAX_CLOUDS * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private readonly look = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * MAX_CLOUDS * 3), 3).setUsage(THREE.DynamicDrawUsage);
  private readonly order: Array<{ x: number; y: number; z: number; size: number; spin: number; alpha: number; shade: number; d: number }> = [];

  constructor() {
    const quad = new THREE.PlaneGeometry(2, 2);
    const geo = new THREE.InstancedBufferGeometry();
    geo.setIndex(quad.getIndex());
    geo.setAttribute('position', quad.getAttribute('position'));
    geo.setAttribute('uv', quad.getAttribute('uv'));
    geo.setAttribute('aPlace', this.place);
    geo.setAttribute('aLook', this.look);
    geo.instanceCount = 0;
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        attribute vec4 aPlace;
        attribute vec3 aLook;
        varying vec2 vUv;
        varying vec2 vLocal;
        varying float vAlpha, vShade, vSeed;
        void main() {
          vUv = uv * 2.0 - 1.0;
          float c = cos(aLook.x), s = sin(aLook.x);
          vLocal = mat2(c, s, -s, c) * vUv;
          vAlpha = aLook.y;
          vShade = aLook.z;
          vSeed = fract(aLook.z * 91.7) * 40.0;
          vec4 mv = modelViewMatrix * vec4(aPlace.xyz, 1.0);
          mv.xy += position.xy * aPlace.w;
          // Dissolve layers about to clip the lens
          vAlpha *= smoothstep(0.4, 2.4, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying vec2 vLocal;
        varying float vAlpha, vShade, vSeed;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
        }
        void main() {
          float r = length(vUv);
          vec2 q = vLocal * 1.9 + vSeed;
          float n = noise(q) * 0.6 + noise(q * 2.3 + 7.0) * 0.4;
          float a = smoothstep(1.0, 0.25, r + (n - 0.5) * 0.75) * vAlpha;
          if (a < 0.004) discard;
          // Sunlit crown, cooler belly
          float lit = clamp(0.5 + vUv.y * 0.35 - vUv.x * 0.15 + (n - 0.5) * 0.7, 0.0, 1.0);
          vec3 col = mix(vec3(0.47, 0.5, 0.56), vec3(0.98, 0.95, 0.9), lit * 0.75 + vShade * 0.25);
          // Authored in display space; linearise so both render paths agree
          gl_FragColor = vec4(pow(col, vec3(2.2)), a);
          #include <colorspace_fragment>
        }`
    });
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.mesh.visible = false;
  }

  update(clouds: readonly SmokeCloudState[], eye: Vec3, t: number): void {
    this.order.length = 0;
    for (const c of clouds.slice(-MAX_CLOUDS)) {
      if (c.remainingSec <= 0) continue;
      const age = Math.max(0, c.maxSec - c.remainingSec);
      const bloom = 1 - Math.pow(1 - clamp01(age / 0.7), 3);
      const fade = clamp01(c.remainingSec / 2);
      const inside = Math.hypot(eye.x - c.pos.x, eye.y - c.pos.y, eye.z - c.pos.z) < c.radius;
      const reach = c.radius * (0.25 + 0.75 * bloom);
      const seed = c.pos.x * 12.9 + c.pos.z * 7.7;
      for (let i = 0; i < PUFFS; i++) {
        // Golden-angle packing: a dense base ring filling up into a domed crown
        const k = (i + 0.5) / PUFFS;
        const a = i * 2.39996 + seed;
        const lift = Math.pow((i * 0.618034) % 1, 1.4);
        const flat = Math.sqrt(k) * Math.sqrt(1 - lift * lift * 0.8) * 0.74;
        const drift = t * (0.1 + (i % 5) * 0.03) * (i % 2 ? 1 : -1);
        const x = c.pos.x + Math.cos(a + drift * 0.5) * flat * reach;
        const z = c.pos.z + Math.sin(a + drift * 0.5) * flat * reach;
        const y = Math.max(0, c.pos.y) + reach * (0.12 + lift * 0.56) + Math.sin(t * 0.6 + i) * 0.12 + (1 - fade) * 0.7;
        const size = reach * (0.4 + ((i * 7) % 11) * 0.014) * (1 + (1 - fade) * 0.35);
        const alpha = (inside ? 0.26 : 0.55) * fade * Math.min(1, bloom * 1.4);
        this.order.push({ x, y, z, size, spin: a + drift, alpha, shade: lift * 0.9 + (i % 7) * 0.014, d: (x - eye.x) ** 2 + (y - eye.y) ** 2 + (z - eye.z) ** 2 });
      }
    }
    this.mesh.visible = this.order.length > 0;
    this.mesh.geometry.instanceCount = this.order.length;
    if (!this.mesh.visible) return;
    this.order.sort((p, q) => q.d - p.d);
    this.order.forEach((p, i) => {
      this.place.setXYZW(i, p.x, p.y, p.z, p.size);
      this.look.setXYZ(i, p.spin, p.alpha, p.shade);
    });
    this.place.needsUpdate = this.look.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

/* ------------------------------------------------------------------ */
/* System                                                              */
/* ------------------------------------------------------------------ */

interface Tracer {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  max: number;
}

interface Ring {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  max: number;
  size: number;
  alpha: number;
}

/** A tank round on its way. The simulation resolves the hit at once; the eye gets a tenth of a second of flight. */
interface Shell {
  mesh: THREE.Mesh;
  from: THREE.Vector3;
  to: THREE.Vector3;
  t: number;
  /** Flight time; 0 while idle. */
  span: number;
  trail: number;
}

const SHELL_SPEED = 260;

const GLASS_SEGMENTS = new Map(
  CITY_LAYOUT.enterableBuildings.flatMap((b) => b.walls).flatMap((w) => (w.glassId ? [[w.glassId, w] as const] : []))
);

const RARITY_GLOW: Record<LootRarity, { color: number; count: number }> = {
  common: { color: 0xb8c0c8, count: 6 },
  uncommon: { color: 0x4be08a, count: 14 },
  rare: { color: 0x4a9dff, count: 26 },
  epic: { color: 0xb866ff, count: 42 },
  legendary: { color: 0xffc23d, count: 80 }
};

const rand = (a: number, b: number): number => a + Math.random() * (b - a);
const UP = new THREE.Vector3(0, 1, 0);

export class VfxSystem {
  readonly root = new THREE.Group();
  private readonly glow = new ParticleCloud(2800, THREE.AdditiveBlending);
  private readonly smoke = new ParticleCloud(900, THREE.NormalBlending);
  private readonly shards: FlakePool;
  private readonly bills: FlakePool;
  private readonly coins: FlakePool;
  /** Coins the slot hopper still owes the tray. */
  private hopper = 0;
  private hopperDebt = 0;
  /** A natural blackjack is celebrated like a jackpot. */
  private natural = false;
  private readonly tracers: Tracer[] = [];
  private readonly rings: Ring[] = [];
  private readonly clouds = new SmokeVolume();
  private map: MapId | null = null;
  private sparkDebt = 0;
  private barricadeTier = 0;
  private readonly flashLight = new THREE.PointLight(0xffc06a, 0, 14, 1.8);
  private readonly tracerGeo: THREE.BufferGeometry;
  private readonly ringGeo: THREE.BufferGeometry;
  private readonly drillPoint: Vec3;
  private flash = 0;
  private readonly shells: Shell[] = [];
  private readonly shellGeo: THREE.BufferGeometry;
  private readonly shellMat: THREE.MeshBasicMaterial;
  /** Lights the street for the moment a shell goes off. */
  private readonly blastLight = new THREE.PointLight(0xff8a3a, 0, 46, 1.5);
  private blast = 0;
  private readonly soot: Array<Vec3 & { wait: number }> = [];
  private emitDebt = 0;
  private trailDebt = 0;
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();

  constructor() {
    this.root.name = 'vfx';
    // Mirror-like flakes: each one flashes as its spin sweeps past the sun
    this.shards = new FlakePool(960, new THREE.CircleGeometry(0.5, 3), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.12, metalness: 0.75, emissive: 0x7fdcff, emissiveIntensity: 0.16, transparent: true, opacity: 0.8 }));
    this.bills = new FlakePool(220, new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.8, emissive: 0x1c5a34, emissiveIntensity: 0.35 }));
    const coin = new THREE.CylinderGeometry(0.5, 0.5, 0.012, 20);
    coin.rotateX(Math.PI / 2);
    this.coins = new FlakePool(420, coin, new THREE.MeshStandardMaterial({ roughness: 0.2, metalness: 0.85, emissive: 0x8a5200, emissiveIntensity: 0.55 }));
    this.root.add(this.coins.mesh, this.clouds.mesh, this.smoke.points, this.glow.points, this.shards.mesh, this.bills.mesh, this.flashLight, this.blastLight);

    this.tracerGeo = new THREE.CylinderGeometry(1, 0.35, 1, 6, 1, true);
    this.tracerGeo.translate(0, 0.5, 0);
    for (let i = 0; i < 20; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      const mesh = new THREE.Mesh(this.tracerGeo, mat);
      mesh.visible = false;
      this.tracers.push({ mesh, mat, life: 0, max: 1 });
      this.root.add(mesh);
    }
    this.ringGeo = new THREE.RingGeometry(0.72, 1, 48);
    for (let i = 0; i < 8; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
      const mesh = new THREE.Mesh(this.ringGeo, mat);
      mesh.visible = false;
      this.rings.push({ mesh, mat, life: 0, max: 1, size: 1, alpha: 0.42 });
      this.root.add(mesh);
    }

    this.shellGeo = new THREE.CapsuleGeometry(0.09, 0.5, 4, 10);
    this.shellMat = new THREE.MeshBasicMaterial({ color: 0xffd9a0, toneMapped: false });
    for (let i = 0; i < 4; i++) {
      const mesh = new THREE.Mesh(this.shellGeo, this.shellMat);
      mesh.visible = false;
      this.shells.push({ mesh, from: new THREE.Vector3(), to: new THREE.Vector3(), t: 0, span: 0, trail: 0 });
      this.root.add(mesh);
    }

    const vd = CITY_LAYOUT.enterableBuildings.find((b) => b.vaultDoor)?.vaultDoor;
    this.drillPoint = vd
      ? { x: vd.center.x + 1.05, y: vd.center.y - 0.1, z: vd.center.z + vd.thickness * 0.4 + 0.16 }
      : { x: 0, y: 1.5, z: 0 };
  }

  /* ---------------------------- bursts ---------------------------- */

  private tracer(from: THREE.Vector3, to: Vec3, color: number, width = 0.022, life = 0.075): void {
    const t = this.tracers.reduce((best, c) => (c.life < best.life ? c : best));
    this.b.set(to.x, to.y, to.z).sub(from);
    const len = this.b.length();
    if (len < 0.5) return;
    t.mesh.position.copy(from);
    t.mesh.quaternion.setFromUnitVectors(UP, this.b.divideScalar(len));
    t.mesh.scale.set(width, len, width);
    t.mat.color.setHex(color);
    t.life = t.max = life;
    t.mesh.visible = true;
  }

  /** Sentry burst: a fat red-hot beam that is easy to follow from the yard. */
  private sentryShot(from: THREE.Vector3, to: Vec3): void {
    const len = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) || 1;
    const dir = { x: (to.x - from.x) / len, y: (to.y - from.y) / len, z: (to.z - from.z) / len };
    from.set(from.x + dir.x * 0.9, from.y + dir.y * 0.9, from.z + dir.z * 0.9);
    this.tracer(from, to, 0xff4a2a, 0.05);
    this.tracer(from, to, 0xfff0c8, 0.018);
    this.muzzleFlash(from, dir, false);
    this.spray(to, { x: -dir.x, y: 0.4, z: -dir.z }, 8, 5, [0xffd98a, 0xff7a3c], 0.05, 0.35);
  }

  /** Main gun: a star of flame out of the brake, smoke kicked off the road, and the round streaking away. */
  private cannon(breech: Vec3, hit: Vec3): void {
    const dir = this.b.set(hit.x - breech.x, hit.y - breech.y, hit.z - breech.z);
    const len = dir.length() || 1;
    dir.divideScalar(len);
    // The shot is reported from the turret's centre; flame and smoke belong at the end of the barrel
    const out = Math.min(4.3, len * 0.5);
    const flat = Math.hypot(dir.x, dir.z) || 1;
    const from = { x: breech.x + (dir.x / flat) * out, y: breech.y, z: breech.z + (dir.z / flat) * out };
    const d = { x: dir.x, y: dir.y, z: dir.z };
    const side = { x: -d.z, z: d.x };
    this.glow.emit({ x: from.x, y: from.y, z: from.z, vx: 0, vy: 0, vz: 0, life: 0.13, size: 3.6, color: 0xffa040, alpha: 0.95 });
    this.glow.emit({ x: from.x, y: from.y, z: from.z, vx: 0, vy: 0, vz: 0, life: 0.09, size: 1.7, color: 0xffffff });
    for (let i = 0; i < 46; i++) {
      // Two thirds straight ahead, the rest out of the muzzle brake's side ports
      const port = i % 3 === 0 ? (i % 2 ? 1 : -1) : 0;
      const s = rand(6, port ? 13 : 26);
      this.glow.emit({
        x: from.x, y: from.y, z: from.z,
        vx: d.x * s * (port ? 0.3 : 1) + side.x * port * s + rand(-1.4, 1.4), vy: d.y * s + rand(-1, 1.8), vz: d.z * s * (port ? 0.3 : 1) + side.z * port * s + rand(-1.4, 1.4),
        life: rand(0.07, 0.24), size: rand(0.16, 0.42), color: [0xffe2a0, 0xffa23c, 0xff6a1c][i % 3], drag: 5
      });
    }
    for (let i = 0; i < 22; i++) {
      const s = rand(1, 8);
      this.smoke.emit({ x: from.x, y: from.y, z: from.z, vx: d.x * s + rand(-1, 1), vy: rand(0.1, 1.1), vz: d.z * s + rand(-1, 1), life: rand(0.7, 1.8), size: 0.5, grow: 2, color: i % 2 ? 0xbdb4a8 : 0x8b847b, alpha: 0.36, drag: 2.6 });
    }
    this.puff({ x: from.x, y: 0.25, z: from.z }, 14, 0xcdb795, 0.34, 4.2, 0.6, 1.3, 0.5);
    this.flashLight.position.set(from.x + d.x * 2, from.y + 0.5, from.z + d.z * 2);
    this.flash = 2.4;
    this.a.set(from.x, from.y, from.z);
    this.tracer(this.a, hit, 0xffb35a, 0.09, 0.16);
    this.tracer(this.a, hit, 0xfff3d0, 0.035, 0.11);
    const shell = this.shells.reduce((best, s) => (s.span === 0 ? s : best), this.shells[0]);
    shell.from.set(from.x, from.y, from.z);
    shell.to.set(hit.x, hit.y, hit.z);
    shell.t = shell.trail = 0;
    shell.span = Math.max(0.03, Math.min(0.28, len / SHELL_SPEED));
    shell.mesh.quaternion.setFromUnitVectors(UP, this.b.set(d.x, d.y, d.z));
    shell.mesh.visible = true;
  }

  private flyShells(dt: number): void {
    for (const s of this.shells) {
      if (s.span === 0) continue;
      s.t += dt;
      const k = Math.min(1, s.t / s.span);
      s.mesh.position.lerpVectors(s.from, s.to, k);
      for (; s.trail < k; s.trail += 0.06) {
        this.a.lerpVectors(s.from, s.to, s.trail);
        this.smoke.emit({ x: this.a.x, y: this.a.y, z: this.a.z, vx: rand(-0.3, 0.3), vy: rand(0, 0.5), vz: rand(-0.3, 0.3), life: rand(0.4, 0.9), size: 0.2, grow: 0.6, color: 0xd8d2c8, alpha: 0.3, drag: 1 });
      }
      if (k < 1) continue;
      s.span = 0;
      s.mesh.visible = false;
      this.explosion(s.to);
    }
  }

  /** Fireball, shock ring racing over the asphalt, flung masonry and a dark column that outlives it all. */
  private explosion(p: Vec3): void {
    const y = Math.max(0.4, p.y);
    this.glow.emit({ x: p.x, y: y + 0.6, z: p.z, vx: 0, vy: 0, vz: 0, life: 0.16, size: 12, color: 0xffb060, alpha: 0.9 });
    this.glow.emit({ x: p.x, y: y + 0.5, z: p.z, vx: 0, vy: 0, vz: 0, life: 0.1, size: 6, color: 0xffffff });
    for (let i = 0; i < 110; i++) {
      const a = Math.random() * Math.PI * 2;
      const up = rand(-0.1, 1);
      const s = rand(1.5, 9.5);
      const flat = Math.sqrt(Math.max(0, 1 - up * up));
      this.glow.emit({ x: p.x + rand(-0.5, 0.5), y: y + rand(0, 0.7), z: p.z + rand(-0.5, 0.5), vx: Math.cos(a) * flat * s, vy: up * s + 1.4, vz: Math.sin(a) * flat * s, life: rand(0.25, 0.85), size: rand(0.5, 1.3), grow: 1.1, color: [0xffd070, 0xff8a24, 0xff5212, 0xc22c06][i % 4], alpha: 0.72, drag: 3.2 });
    }
    this.spray({ x: p.x, y: y + 0.3, z: p.z }, { x: 0, y: 1, z: 0 }, 90, 17, [0xffe2a0, 0xffa53c, 0xff6a1c], 0.13, 1.5, 1.5);
    this.soot.push({ x: p.x, y, z: p.z, wait: 0.17 });
    // Dust driven outwards along the ground, ring after ring
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2 + rand(-0.04, 0.04);
      const s = rand(11, 17);
      this.smoke.emit({ x: p.x + Math.cos(a) * 0.8, y: 0.3 + rand(0, 0.3), z: p.z + Math.sin(a) * 0.8, vx: Math.cos(a) * s, vy: rand(0.1, 0.9), vz: Math.sin(a) * s, life: rand(0.8, 1.7), size: 0.7, grow: 2.1, color: i % 2 ? 0xd6c19c : 0xb9a684, alpha: 0.42, drag: 2.7 });
    }
    for (let i = 0; i < 44; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = rand(2, 9);
      const w = rand(0.08, 0.34);
      this.shards.emit({ x: p.x, y: y + 0.3, z: p.z }, Math.cos(a) * s, rand(4, 12), Math.sin(a) * s, w, w * rand(0.6, 1.5), [0x4b4540, 0x6f665c, 0x2e2a28][i % 3], rand(1.4, 2.8), 13, 0.25);
    }
    this.ring({ x: p.x, y: 0.16, z: p.z }, 0xffc890, 11, 0.5, true, 0.85);
    this.ring({ x: p.x, y: 0.2, z: p.z }, 0xfff0d8, 7, 0.34, true, 0.7);
    this.ring({ x: p.x, y: y + 0.9, z: p.z }, 0xff9a4a, 5.2, 0.3, true, 0.5);
    this.blastLight.position.set(p.x, y + 1.8, p.z);
    this.blast = 1;
  }

  /** The dark column rolls out of the fireball once the flash has burnt off. */
  private billow(dt: number): void {
    for (let n = this.soot.length - 1; n >= 0; n--) {
      const p = this.soot[n];
      p.wait -= dt;
      if (p.wait > 0) continue;
      this.soot.splice(n, 1);
      for (let i = 0; i < 46; i++) {
        const a = Math.random() * Math.PI * 2;
        const s = rand(0.6, 3.6);
        this.smoke.emit({ x: p.x + Math.cos(a) * rand(0, 1), y: p.y + rand(0, 1.3), z: p.z + Math.sin(a) * rand(0, 1), vx: Math.cos(a) * s, vy: rand(1.4, 5.2), vz: Math.sin(a) * s, life: rand(1.6, 3.9), size: rand(0.8, 1.4), grow: rand(2, 3.8), color: [0x2c2825, 0x46403b, 0x6a5f55][i % 3], alpha: 0.5, drag: 1.5 });
      }
    }
  }

  /** Door gunner: a slim hot streak down from the sky and a spurt of grit where it lands. */
  private aerialShot(from: Vec3, to: Vec3): void {
    const len = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) || 1;
    const dir = { x: (to.x - from.x) / len, y: (to.y - from.y) / len, z: (to.z - from.z) / len };
    // Sill guns hang below the cabin the shot is reported from
    this.a.set(from.x + dir.x * 1.5, from.y - 0.9 + dir.y * 0.4, from.z + dir.z * 1.5);
    this.tracer(this.a, to, 0xff6a3a, 0.05, 0.11);
    this.tracer(this.a, to, 0xfff2cc, 0.02, 0.085);
    this.muzzleFlash(this.a, dir, false);
    this.spray(to, { x: -dir.x * 0.4, y: 1, z: -dir.z * 0.4 }, 16, 6.5, [0xffe0a0, 0xffa53c, 0xffffff], 0.06, 0.4);
    this.puff(to, 5, 0xcdb795, 0.4, 0.8, 0.2, 0.8, 1.2);
  }

  /** Somebody meets a bumper: dust, a pale shock and a few scattered belongings. */
  private roadkill(p: Vec3): void {
    const at = { x: p.x, y: Math.max(0.7, p.y + 0.7), z: p.z };
    this.glow.emit({ x: at.x, y: at.y, z: at.z, vx: 0, vy: 0, vz: 0, life: 0.08, size: 1.5, color: 0xfff0d0, alpha: 0.7 });
    this.spray(at, { x: 0, y: 0.7, z: 0 }, 20, 6, [0xfff4dc, 0xffd9a0, 0xffffff], 0.05, 0.35, 1.4);
    this.puff({ x: p.x, y: 0.3, z: p.z }, 16, 0xd8c5a2, 0.44, 3.2, 0.4, 1.1, 0.9);
    this.puff(at, 6, 0xefe6d6, 0.34, 1.6, 0.3, 0.6, 0.5);
    for (let i = 0; i < 9; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = rand(1, 3.8);
      this.bills.emit(at, Math.cos(a) * s, rand(2, 5), Math.sin(a) * s, rand(0.08, 0.2), rand(0.06, 0.13), [0xf3efe4, 0x4c8fd6, 0xe8b24a][i % 3], rand(1.2, 2.2), 8, 0.6);
    }
    this.ring({ x: p.x, y: 0.13, z: p.z }, 0xfff0d8, 2.4, 0.26, true, 0.4);
  }

  private muzzleFlash(p: THREE.Vector3, dir: Vec3, suppressed: boolean): void {
    if (suppressed) {
      // The can swallows the flame: a dull ember and a thread of gas
      this.glow.emit({ x: p.x, y: p.y, z: p.z, vx: 0, vy: 0, vz: 0, life: 0.04, size: 0.14, color: 0xff9a4a, alpha: 0.4 });
      for (let i = 0; i < 3; i++) this.smoke.emit({ x: p.x, y: p.y, z: p.z, vx: dir.x * rand(0.6, 2), vy: 0.35 + rand(0, 0.3), vz: dir.z * rand(0.6, 2), life: rand(0.35, 0.7), size: 0.05, grow: 0.26, color: 0xd9d6d0, alpha: 0.2, drag: 3 });
      return;
    }
    this.glow.emit({ x: p.x, y: p.y, z: p.z, vx: 0, vy: 0, vz: 0, life: 0.06, size: 0.6, color: 0xffb347, alpha: 0.95 });
    this.glow.emit({ x: p.x, y: p.y, z: p.z, vx: 0, vy: 0, vz: 0, life: 0.045, size: 0.26, color: 0xffffff });
    for (let i = 0; i < 7; i++) {
      const s = rand(4, 11);
      this.glow.emit({ x: p.x, y: p.y, z: p.z, vx: dir.x * s + rand(-1.6, 1.6), vy: dir.y * s + rand(-1.2, 1.6), vz: dir.z * s + rand(-1.6, 1.6), life: rand(0.05, 0.14), size: 0.06, color: 0xffcf7a });
    }
    this.smoke.emit({ x: p.x, y: p.y, z: p.z, vx: dir.x, vy: 0.5, vz: dir.z, life: 0.5, size: 0.1, grow: 0.4, color: 0xcfc6ba, alpha: 0.22, drag: 2 });
    // Ahead of the barrel, so it lights the scene rather than bleaching the gun
    this.flashLight.position.set(p.x + dir.x * 1.5, p.y + dir.y * 1.5 + 0.2, p.z + dir.z * 1.5);
    this.flash = 1;
  }

  private spray(p: Vec3, n: Vec3, count: number, speed: number, colors: number[], size: number, life: number, spread = 1): void {
    for (let i = 0; i < count; i++) {
      const s = rand(0.25, 1) * speed;
      this.glow.emit({
        x: p.x,
        y: p.y,
        z: p.z,
        vx: n.x * s + rand(-1, 1) * spread * speed * 0.45,
        vy: n.y * s + rand(-0.6, 1) * spread * speed * 0.45,
        vz: n.z * s + rand(-1, 1) * spread * speed * 0.45,
        life: life * rand(0.45, 1),
        size: size * rand(0.6, 1.3),
        color: colors[Math.floor(Math.random() * colors.length)],
        gravity: 12,
        drag: 0.8
      });
    }
  }

  private puff(p: Vec3, count: number, color: number, alpha: number, speed: number, size: number, life: number, rise = 0.6): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = rand(0.3, 1) * speed;
      this.smoke.emit({ x: p.x + rand(-0.15, 0.15), y: p.y + rand(-0.1, 0.2), z: p.z + rand(-0.15, 0.15), vx: Math.cos(a) * s, vy: rise * rand(0.4, 1.4), vz: Math.sin(a) * s, life: life * rand(0.6, 1), size, grow: size * 2.6, color, alpha, drag: 1.8 });
    }
  }

  private ring(p: Vec3, color: number, size: number, life: number, flat: boolean, alpha = 0.42): void {
    const r = this.rings.reduce((best, c) => (c.life < best.life ? c : best));
    r.mesh.position.set(p.x, p.y, p.z);
    r.mesh.rotation.set(flat ? -Math.PI / 2 : 0, 0, 0);
    r.mat.color.setHex(color);
    r.life = r.max = life;
    r.size = size;
    r.alpha = alpha;
    r.mesh.visible = true;
  }

  private coin(p: Vec3, vx: number, vy: number, vz: number, life: number, floor?: number): void {
    const size = rand(0.055, 0.08);
    this.coins.emit(p, vx, vy, vz, size, size, Math.random() < 0.75 ? 0xffc93c : 0xffe79a, life, 9.2, 0.15, floor);
  }

  /** Coins rattle out of the chute into the tray; the odd one bounces over the lip. */
  private pourCoins(dt: number): void {
    if (this.hopper <= 0) return;
    this.hopperDebt += dt * 60;
    const { coinChute: c, coinTray } = CASINO_SPOTS;
    while (this.hopperDebt >= 1 && this.hopper > 0) {
      this.hopperDebt--;
      this.hopper--;
      const spill = Math.random() < 0.3;
      this.coin({ x: c.x + rand(-0.15, 0.15), y: c.y + rand(-0.03, 0.03), z: c.z - 0.04 }, rand(-0.45, 0.45), rand(0.2, spill ? 1.9 : 0.7), spill ? rand(0.8, 1.9) : rand(0.05, 0.2), rand(1.4, 2.6), spill ? undefined : coinTray + rand(0, 0.05));
      if (this.hopper % 3 === 0) this.glow.emit({ x: c.x + rand(-0.3, 0.3), y: c.y + rand(-0.12, 0.08), z: c.z + 0.05, vx: rand(-0.3, 0.3), vy: rand(0.2, 0.9), vz: rand(0.1, 0.5), life: rand(0.25, 0.6), size: rand(0.03, 0.07), color: 0xffe08a, drag: 1 });
    }
  }

  /** Winnings erupt from the machine or the table, never from the player, so the view stays clear. */
  private casinoWin(e: Extract<GameEvent, { type: 'casino_result' }>, big: boolean): void {
    const slots = e.game === 'slots';
    const { coinChute, bjCards, wheel } = CASINO_SPOTS;
    const p = slots ? { x: coinChute.x, y: 2.5, z: coinChute.z - 0.25 } : e.game === 'blackjack' ? bjCards : { x: wheel.x, y: wheel.y + 0.3, z: wheel.z };
    if (slots) this.hopper += big ? 170 : 34;
    const n = big ? 110 : slots ? 14 : 34;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = rand(0.3, big ? 2.1 : 1.1);
      this.coin({ x: p.x, y: p.y, z: p.z }, Math.cos(a) * s, rand(2, big ? 5.6 : 3.6), Math.sin(a) * s, rand(1.4, 2.6));
    }
    this.spray(p, { x: 0, y: 1, z: 0 }, big ? 130 : 42, big ? 6 : 3.6, [0xffd257, 0xfff2c0, big ? 0xff4fa8 : 0xffb52e], 0.06, big ? 1.5 : 0.9, 0.8);
    // A halo on the felt; in front of the cabinet it would only cover the reels
    if (!slots) this.ring({ x: p.x, y: p.y + 0.02, z: p.z }, 0xffd257, big ? 2.2 : 1.1, big ? 1 : 0.7, true, 0.3);
  }

  private fountain(p: Vec3, scale: number, flakes = [0x7fd694, 0x53b56d, 0xffd257, 0xf4f0d8]): void {
    for (let i = 0; i < 46 * scale; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = rand(0.6, 3.6);
      this.bills.emit({ x: p.x, y: p.y + 0.8, z: p.z }, Math.cos(a) * s, rand(5, 10.5), Math.sin(a) * s, 0.26, 0.12, flakes[i % 4], rand(2, 3.4), 6.5, 1.1);
    }
    this.spray({ x: p.x, y: p.y + 0.8, z: p.z }, { x: 0, y: 1, z: 0 }, 70 * scale, 10, [0xffd257, 0x5dffa6, 0xffffff], 0.13, 1.6, 0.7);
    this.ring({ x: p.x, y: p.y + 0.12, z: p.z }, 0x5dffa6, 7 * scale, 0.9, true);
    this.ring({ x: p.x, y: p.y + 0.14, z: p.z }, 0xffd257, 4.4 * scale, 1.2, true);
  }

  /** Upward sparkle whose size and colour say how good the find was. */
  private reveal(p: Vec3, rarity: LootRarity): void {
    const { color, count } = RARITY_GLOW[rarity];
    for (let i = 0; i < count; i++) {
      const a = i * 2.4;
      const r = rand(0.05, 0.45);
      this.glow.emit({ x: p.x + Math.cos(a) * r, y: p.y + rand(0, 0.35), z: p.z + Math.sin(a) * r, vx: Math.cos(a) * 0.35, vy: rand(0.5, 1.9), vz: Math.sin(a) * 0.35, life: rand(0.5, 1.3), size: rand(0.03, 0.1), color: i % 4 ? color : 0xffffff, drag: 1 });
    }
    if (rarity === 'epic' || rarity === 'legendary') {
      this.glow.emit({ x: p.x, y: p.y + 0.3, z: p.z, vx: 0, vy: 0, vz: 0, life: 0.35, size: 1.6, color, alpha: 0.55 });
      this.ring({ x: p.x, y: p.y + 0.1, z: p.z }, color, rarity === 'legendary' ? 2.6 : 1.7, 0.7, true);
    }
  }

  /** Green motes spiralling up around whoever was patched up. */
  private heal(p: Vec3): void {
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 5;
      this.glow.emit({ x: p.x + Math.cos(a) * 0.5, y: p.y + 0.15 + (i / 40) * 1.4, z: p.z + Math.sin(a) * 0.5, vx: -Math.sin(a) * 0.7, vy: rand(0.5, 1.4), vz: Math.cos(a) * 0.7, life: rand(0.6, 1.2), size: rand(0.05, 0.12), color: i % 3 ? 0x4dffa0 : 0xeafff2, drag: 0.8 });
    }
  }

  private arcBurst(p: Vec3, n: Vec3): void {
    const colors = [0x3f8cff, 0x9fd4ff, 0xffffff];
    this.spray(p, n, 70, 8, colors, 0.075, 0.6, 1.1);
    // Jagged filaments: short chains of hot points
    for (let k = 0; k < 7; k++) {
      let { x, y, z } = p;
      for (let i = 0; i < 9; i++) {
        x += rand(-0.13, 0.13) + n.x * 0.09;
        y += rand(-0.15, 0.15);
        z += rand(-0.13, 0.13) + n.z * 0.09;
        this.glow.emit({ x, y, z, vx: 0, vy: 0, vz: 0, life: rand(0.08, 0.26), size: 0.12, color: colors[k % 2], alpha: 0.95 });
      }
    }
    this.glow.emit({ x: p.x, y: p.y, z: p.z, vx: 0, vy: 0, vz: 0, life: 0.16, size: 2.6, color: 0x2f7dff, alpha: 0.8 });
    this.puff(p, 8, 0x59616b, 0.42, 0.7, 0.25, 1.8, 1.1);
  }

  /** A whole shopfront coming down: slabs, flying shards, glitter and a rolling sheet of glass dust. */
  private storefrontCrash(pos: Vec3, glassId: string | undefined, player: PlayerState): void {
    const pane = glassId ? GLASS_SEGMENTS.get(glassId) : undefined;
    const ax = pane?.x1 ?? pos.x - 1.5;
    const az = pane?.z1 ?? pos.z;
    const dx = (pane?.x2 ?? pos.x + 1.5) - ax;
    const dz = (pane?.z2 ?? pos.z) - az;
    const len = Math.hypot(dx, dz) || 1;
    const top = Math.min(pane?.height ?? 3, 5) - 0.3;
    // Unit normal pointing away from whoever hit it
    let nx = -dz / len;
    let nz = dx / len;
    if ((player.pos.x - pos.x) * nx + (player.pos.z - pos.z) * nz > 0) {
      nx = -nx;
      nz = -nz;
    }
    const along = clamp01(((pos.x - ax) * dx + (pos.z - az) * dz) / (len * len));
    const at = (k: number, y: number): Vec3 => ({ x: ax + dx * k, y, z: az + dz * k });
    const tints = [0xe9fcff, 0xc4f1fb, 0x9fe4f2, 0xffffff];

    // Big plates let go across the full width and drop almost straight down
    for (let i = 0; i < 130; i++) {
      const s = rand(-0.5, 1.1);
      this.shards.emit(at(rand(0.02, 0.98), rand(0.8, top)), nx * s + rand(-0.3, 0.3), rand(-0.6, 1), nz * s + rand(-0.3, 0.3), rand(0.18, 0.55), rand(0.22, 0.75), tints[i % 4], rand(1.5, 2.8), 11, 0.15);
    }
    // Shards blasted off the point of impact, mostly inward with some spitting back
    for (let i = 0; i < 260; i++) {
      const k = clamp01(along + (Math.random() - Math.random()) * Math.min(0.5, 2.4 / len));
      const s = rand(1.5, 8.5) * (i % 4 ? 1 : -0.45);
      const side = rand(-2.6, 2.6);
      const w = rand(0.03, 0.17);
      this.shards.emit(at(k, clamp01(pos.y / 3) * 1.2 + rand(0.2, 1.9)), nx * s + (dx / len) * side, rand(0.4, 5.2), nz * s + (dz / len) * side, w, w * rand(0.7, 2.2), tints[i % 4], rand(1.2, 2.6), 11, 0.35);
    }
    // Second, finer wave that keeps glittering after the crash
    for (let i = 0; i < 190; i++) {
      const s = rand(-1.4, 4);
      const p = at(rand(0, 1), rand(0.3, top));
      this.glow.emit({ x: p.x, y: p.y, z: p.z, vx: nx * s + rand(-1, 1), vy: rand(-0.4, 3.4), vz: nz * s + rand(-1, 1), life: rand(0.5, 1.7), size: rand(0.025, 0.08), color: [0xd9faff, 0xffffff, 0xffe2b0][i % 3], gravity: 9, drag: 0.5 });
    }
    const puffs = Math.round(16 + len * 1.6);
    for (let i = 0; i < puffs; i++) {
      const p = at((i + Math.random()) / puffs, rand(0.15, 2.1));
      const s = rand(0.3, 1.9);
      this.smoke.emit({ x: p.x, y: p.y, z: p.z, vx: nx * s + rand(-0.4, 0.4), vy: rand(0.05, 0.7), vz: nz * s + rand(-0.4, 0.4), life: rand(1, 2.4), size: rand(0.35, 0.7), grow: rand(1.1, 2.2), color: i % 3 ? 0xe4eef0 : 0xd8cdbb, alpha: 0.2, drag: 1.5 });
    }
    this.glow.emit({ x: pos.x, y: pos.y, z: pos.z, vx: 0, vy: 0, vz: 0, life: 0.09, size: 1.6, color: 0xdff8ff, alpha: 0.4 });
  }

  /** Sparks and glitter overshoot white in the HDR pipeline so they pick up bloom. */
  setHdr(on: boolean): void {
    this.glow.material.uniforms.uGain.value = on ? 2.4 : 1;
  }

  private breakerFace(pos: Vec3): { p: Vec3; n: Vec3 } {
    const { dir } = breakerMount(pos);
    const n = { x: dir === 'E' ? 1 : dir === 'W' ? -1 : 0, y: 0, z: dir === 'S' ? 1 : dir === 'N' ? -1 : 0 };
    return { p: { x: pos.x + n.x * 0.2, y: pos.y, z: pos.z + n.z * 0.2 }, n };
  }

  private handle(e: GameEvent, playerMuzzle: THREE.Vector3, player: PlayerState): void {
    switch (e.type) {
      case 'gunshot': {
        const from = e.fromPlayer ? this.a.copy(playerMuzzle) : this.a.set(e.pos.x + e.dir.x * 0.6, e.pos.y, e.pos.z + e.dir.z * 0.6);
        const quiet = e.suppressed === true;
        // Drawn from the `turret_fire` event that accompanies it
        if (e.weapon === 'turret') break;
        const hostile = e.weapon === 'raider_rifle' ? 0xff5a3c : 0xff9d7a;
        this.tracer(from, e.endPos, e.fromPlayer ? (quiet ? 0x8f8872 : 0xffe6a8) : hostile, quiet ? 0.011 : e.weapon === 'shotgun' ? 0.014 : 0.022);
        this.muzzleFlash(from, e.dir, quiet);
        // A slug of smoke rolls out behind the pellets
        if (e.weapon === 'shotgun' && !quiet) this.puff({ x: from.x + e.dir.x * 0.4, y: from.y, z: from.z + e.dir.z * 0.4 }, 3, 0xcfc6ba, 0.2, 0.7, 0.18, 0.8, 0.4);
        break;
      }
      case 'hit_spark':
        this.spray(e.pos, e.normal, 18, 6.5, [0xffd98a, 0xffa53c, 0xffffff], 0.055, 0.42);
        this.puff(e.pos, 4, 0xcdb795, 0.38, 0.7, 0.14, 0.7);
        break;
      case 'glass_shatter':
        if (e.heavy) {
          this.storefrontCrash(e.pos, e.glassId, player);
          break;
        }
        for (let i = 0; i < 56; i++) {
          const a = Math.random() * Math.PI * 2;
          const s = rand(0.6, 3.8);
          this.shards.emit({ x: e.pos.x + rand(-0.7, 0.7), y: e.pos.y + rand(0, 0.5), z: e.pos.z + rand(-0.4, 0.4) }, Math.cos(a) * s, rand(1, 4.6), Math.sin(a) * s, rand(0.05, 0.17), rand(0.05, 0.2), i % 3 ? 0xe4fbff : 0x8fe9ff, rand(1, 2), 11, 0.4);
        }
        this.spray(e.pos, { x: 0, y: 1, z: 0 }, 34, 4, [0xc9f7ff, 0xffffff, 0x7fe3ff], 0.07, 0.8, 1.4);
        break;
      case 'drill_jam': {
        const p = this.drillPoint;
        this.spray(p, { x: 0, y: 0.3, z: 1 }, 44, 8, [0xff3b2a, 0xff7a3c, 0xffd0a0], 0.09, 0.6);
        this.puff(p, 12, 0xa83a30, 0.5, 1.4, 0.3, 1.5, 1);
        this.ring(p, 0xff3b2a, 1.7, 0.4, false);
        this.glow.emit({ x: p.x, y: p.y, z: p.z, vx: 0, vy: 0, vz: 0, life: 0.18, size: 2.4, color: 0xff2a1a });
        break;
      }
      case 'vault_open': {
        const p = { x: e.pos.x, y: 1.75, z: e.pos.z + 0.6 };
        for (let i = 0; i < 44; i++) {
          const a = (i / 44) * Math.PI * 2;
          this.smoke.emit({ x: p.x + Math.cos(a) * 1.9, y: p.y + Math.sin(a) * 1.6, z: p.z, vx: Math.cos(a) * 1.7, vy: Math.sin(a) * 1.1 + 0.3, vz: rand(0.6, 2.4), life: rand(1.6, 3), size: 0.6, grow: 2.2, color: i % 2 ? 0xe8c987 : 0xcbb79a, alpha: 0.34, drag: 1.2 });
        }
        this.spray(p, { x: 0, y: 0.4, z: 1 }, 130, 9, [0xffd257, 0xffb12a, 0xfff2c0], 0.1, 1.7, 1.2);
        this.ring(p, 0xffd257, 5.6, 0.9, false);
        this.ring({ x: p.x, y: 0.14, z: p.z }, 0xffc040, 8, 1.3, true);
        break;
      }
      case 'loot_grabbed': {
        const n = 8 + Math.min(18, Math.round(e.value / 800));
        for (let i = 0; i < n; i++) {
          const a = Math.random() * Math.PI * 2;
          this.bills.emit({ x: e.pos.x + Math.cos(a) * 0.3, y: e.pos.y + 0.2, z: e.pos.z + Math.sin(a) * 0.3 }, Math.cos(a) * 0.7, rand(1.8, 3.2), Math.sin(a) * 0.7, 0.2, 0.095, i % 4 ? 0x74cf8c : 0xffd257, rand(1.1, 1.8), 1.6, 1.3);
        }
        for (let i = 0; i < 34; i++) this.glow.emit({ x: e.pos.x + rand(-0.5, 0.5), y: e.pos.y + rand(0, 0.4), z: e.pos.z + rand(-0.5, 0.5), vx: rand(-0.3, 0.3), vy: rand(0.8, 2.6), vz: rand(-0.3, 0.3), life: rand(0.6, 1.4), size: rand(0.05, 0.13), color: i % 3 ? 0x3dff95 : 0xfff0a0, drag: 0.7 });
        break;
      }
      case 'fence_sold':
        // Erupt on the customer's side of the counter, not inside the van
        this.fountain({ x: (e.pos.x + player.pos.x) / 2, y: 0.2, z: (e.pos.z + player.pos.z) / 2 }, 1);
        break;
      case 'loot_revealed':
        this.reveal(e.pos, e.item.rarity);
        break;
      case 'turret_fire':
        this.sentryShot(this.a.set(e.from.x, e.from.y, e.from.z), e.to);
        break;
      case 'barricade_hit': {
        // Raiders come from the street side (+Z)
        const steel = this.barricadeTier === 2;
        const n = { x: 0, y: 0.35, z: 1 };
        this.spray(e.pos, n, steel ? 34 : 14, steel ? 8 : 5, steel ? [0xffe0a0, 0xffa53c, 0xffffff] : [0xffb060, 0xffd98a], steel ? 0.065 : 0.05, 0.5, 1.1);
        if (steel) this.glow.emit({ x: e.pos.x, y: e.pos.y, z: e.pos.z + 0.1, vx: 0, vy: 0, vz: 0, life: 0.08, size: 0.9, color: 0xffc070, alpha: 0.7 });
        else for (let i = 0; i < 12; i++) this.shards.emit(e.pos, rand(-1.8, 1.8), rand(1, 3.6), rand(0.4, 2.8), rand(0.03, 0.06), rand(0.12, 0.3), i % 2 ? 0x9b7650 : 0x74573a, rand(0.8, 1.6), 11, 0.4);
        this.puff(e.pos, 4, steel ? 0x9aa0a6 : 0xb89a74, 0.34, 0.7, 0.2, 0.9, 0.5);
        // The panel that takes the last hit goes down in a heap
        if (e.remainingHp <= 0) for (let k = -3; k <= 3; k++) this.puff({ x: e.pos.x + k * 1.6, y: 0.4, z: e.pos.z }, 6, 0xa8927a, 0.42, 1.8, 0.6, 2, 0.9);
        break;
      }
      case 'raid_ended':
        if (e.victory) this.fountain(player.pos, 1.1);
        break;
      case 'casino_sfx':
        if (e.kind === 'coin_drop') this.hopper += 26;
        break;
      case 'casino_result':
        if (e.delta > 0) this.casinoWin(e, e.jackpot === true || this.natural);
        break;
      case 'medkit_used':
        this.heal(player.pos);
        break;
      case 'extracted':
        // The trip home happens in the same step, so celebrate where the player lands
        this.fountain(player.pos, 1.2);
        break;
      case 'breaker_tripped': {
        const { p, n } = this.breakerFace(e.pos);
        this.arcBurst(p, n);
        break;
      }
      case 'shout': {
        const y = e.pos.y + 0.2;
        this.ring({ x: e.pos.x, y, z: e.pos.z }, 0xffe0b0, 8, 0.55, true, 0.2);
        this.ring({ x: e.pos.x, y: y + 1.35, z: e.pos.z }, 0xffe0b0, 3.4, 0.38, true, 0.16);
        break;
      }
      case 'npc_subdued':
        this.puff({ x: e.pos.x, y: e.pos.y + 0.15, z: e.pos.z }, e.method === 'takedown' ? 14 : 6, 0xe6dac4, 0.24, 0.9, 0.28, 1.1, 0.25);
        break;
      case 'smoke_deployed':
        this.glow.emit({ x: e.pos.x, y: e.pos.y + 0.25, z: e.pos.z, vx: 0, vy: 0, vz: 0, life: 0.14, size: 1.1, color: 0xffe2b8, alpha: 0.7 });
        this.puff({ x: e.pos.x, y: e.pos.y + 0.2, z: e.pos.z }, 26, 0xe7e5e1, 0.42, 6, 0.6, 1.1, 0.9);
        break;
      case 'tank_cannon':
        this.cannon(e.from, e.explosionPos);
        break;
      case 'heli_fire':
        this.aerialShot(e.from, e.to);
        break;
      case 'roadkill':
        this.roadkill(e.pos);
        break;
      case 'vehicle_door':
        this.puff({ x: e.pos.x, y: e.pos.y + 0.12, z: e.pos.z }, 4, 0xd9c6a4, 0.18, 0.6, 0.16, 0.7, 0.2);
        break;
      default:
        break;
    }
  }

  /* ---------------------------- frame ----------------------------- */

  update(s: GameSnapshot, events: GameEvent[], playerMuzzle: THREE.Vector3, t: number, dt: number, viewportHeight: number, active: boolean): void {
    // Anything still in the air belongs to the map that was just left behind
    const moved = this.map !== s.currentMap;
    if (moved) {
      this.map = s.currentMap;
      this.clear();
    }
    this.barricadeTier = s.raid.barricadeTier;
    this.natural = s.casino.activeGame === 'blackjack' && s.casino.bjStatus === 'blackjack';
    const arrival = events.reduce((last, e, i) => (e.type === 'map_changed' ? i : last), -1);
    events.forEach((e, i) => {
      if (i >= arrival || e.type === 'extracted') this.handle(e, playerMuzzle, s.player);
    });
    this.flyShells(dt);
    this.billow(dt);
    this.clouds.update(s.smokeClouds, s.camera.pos, t);
    const scale = viewportHeight / (2 * Math.tan((s.camera.fov * Math.PI) / 360));
    this.glow.material.uniforms.uScale.value = scale;
    this.smoke.material.uniforms.uScale.value = scale;

    if (active) this.ambient(s, dt);
    this.glow.update(dt);
    this.smoke.update(dt);
    this.shards.update(dt);
    this.bills.update(dt);
    this.pourCoins(dt);
    this.coins.update(dt);

    for (const tr of this.tracers) {
      if (tr.life <= 0) continue;
      tr.life -= dt;
      tr.mat.opacity = clamp01(tr.life / tr.max);
      tr.mesh.visible = tr.life > 0;
    }
    for (const r of this.rings) {
      if (r.life <= 0) continue;
      r.life -= dt;
      const k = 1 - clamp01(r.life / r.max);
      r.mesh.scale.setScalar(0.2 + r.size * (1 - Math.pow(1 - k, 3)));
      r.mat.opacity = (1 - k) * r.alpha;
      r.mesh.visible = r.life > 0;
    }
    this.flash = damp(this.flash, 0, 34, dt);
    this.flashLight.intensity = this.flash > 0.02 ? this.flash * 34 : 0;
    this.blast = damp(this.blast, 0, 7, dt);
    this.blastLight.intensity = this.blast > 0.01 ? this.blast * 900 : 0;
  }

  private clear(): void {
    this.glow.clear();
    this.smoke.clear();
    this.shards.clear();
    this.bills.clear();
    this.coins.clear();
    this.hopper = this.hopperDebt = 0;
    for (const o of [...this.tracers, ...this.rings]) {
      o.life = 0;
      o.mesh.visible = false;
    }
    for (const s of this.shells) {
      s.span = 0;
      s.mesh.visible = false;
    }
    this.flash = this.blast = 0;
    this.emitDebt = 0;
  }

  /** Continuous emitters driven by world state rather than one-shot events. */
  private ambient(s: GameSnapshot, dt: number): void {
    if (s.nodes.some((n) => n.type === 'vault_door' && n.status === 'drilling')) {
      const p = this.drillPoint;
      this.emitDebt += dt * 130;
      while (this.emitDebt >= 1) {
        this.emitDebt--;
        this.glow.emit({ x: p.x, y: p.y, z: p.z, vx: rand(-2, 2), vy: rand(-0.6, 2.8), vz: rand(1, 4.6), life: rand(0.25, 0.75), size: rand(0.03, 0.075), color: Math.random() > 0.4 ? 0xffa02c : 0xffe58a, gravity: 13 });
      }
      if (Math.random() < dt * 9) this.puff(p, 1, 0xb8aea2, 0.24, 0.4, 0.14, 1.3, 0.8);
    } else this.emitDebt = 0;

    // A dead breaker keeps spitting until the grid comes back
    this.sparkDebt -= dt;
    if (this.sparkDebt <= 0) {
      this.sparkDebt = rand(0.25, 1.3);
      for (const n of s.nodes) {
        if (n.type !== 'breaker_box' || Math.hypot(n.pos.x - s.camera.pos.x, n.pos.z - s.camera.pos.z) > 60) continue;
        const owner = breakerMount(n.pos).building.id;
        if (!s.cameras.some((c) => c.buildingId === owner && c.powerOffRemaining > 0)) continue;
        const f = this.breakerFace(n.pos);
        this.spray(f.p, f.n, 12, 4, [0x4f9bff, 0xcfe8ff, 0xffffff], 0.05, 0.5, 1);
      }
    }

    this.trailDebt += dt;
    if (this.trailDebt < 0.028) return;
    this.trailDebt = 0;
    for (const v of s.vehicles) {
      const d = Math.hypot(v.pos.x - s.camera.pos.x, v.pos.z - s.camera.pos.z);
      if (d > 70) continue;
      const fx = -Math.sin(v.yaw);
      const fz = -Math.cos(v.yaw);
      const rx = Math.cos(v.yaw);
      const rz = -Math.sin(v.yaw);
      const bike = v.kind === 'motorcycle';
      const [axle, track] = bike ? [0.7, 0] : v.kind === 'tank' ? [2.5, 1.5] : [1.4, 0.85];
      for (const side of bike ? [1] : [-1, 1]) {
        if (v.drifting || (v.kind === 'tank' && Math.abs(v.speed) > 2 && Math.random() < 0.25)) {
          const p = { x: v.pos.x - fx * axle + rx * side * track, y: 0.15, z: v.pos.z - fz * axle + rz * side * track };
          this.puff(p, 1, 0xe9e2d6, 0.32, 0.8, 0.5, 1.2, 0.7);
        }
        if (v.boosting) {
          const x = v.pos.x - fx * 2.55 + rx * side * 0.52;
          const z = v.pos.z - fz * 2.55 + rz * side * 0.52;
          const back = v.speed * 0.72 - 3;
          this.glow.emit({ x, y: 0.33, z, vx: fx * back, vy: 0.1, vz: fz * back, life: 0.12, size: 0.34, grow: -0.2, color: v.hasTurbo ? 0x4aa8ff : 0xff8a2c, alpha: 0.9 });
        }
      }
      // Damaged engines smoke
      if (v.hp < v.maxHp * 0.4 && Math.random() < 0.4) {
        this.puff({ x: v.pos.x + fx * (bike ? 0.1 : 1.6), y: v.kind === 'tank' ? 1.7 : bike ? 0.7 : 1, z: v.pos.z + fz * (bike ? 0.1 : 1.6) }, 1, 0x4a4643, 0.4, 0.3, 0.3, 1.6, 1.3);
      }
    }
  }

  dispose(): void {
    this.glow.dispose();
    this.smoke.dispose();
    this.shards.dispose();
    this.bills.dispose();
    this.coins.dispose();
    this.tracers.forEach((t) => t.mat.dispose());
    this.rings.forEach((r) => r.mat.dispose());
    this.clouds.dispose();
    this.shellGeo.dispose();
    this.shellMat.dispose();
    this.tracerGeo.dispose();
    this.ringGeo.dispose();
    this.root.clear();
  }
}
