import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage,
  InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, Matrix4, Mesh, NormalBlending,
  PlaneGeometry, Points, Quaternion, ShaderMaterial, Vector3, type Blending, type IUniform, type Side,
} from 'three';
import {
  ShockRingShader, SparkShader, type ShaderDef, type StageUniforms,
} from './shaders';

export function stageMaterial(
  def: ShaderDef,
  shared: Partial<StageUniforms> & Record<string, IUniform>,
  opts: { blending?: Blending; depthWrite?: boolean; depthTest?: boolean; side?: Side } = {},
): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { ...def.uniforms, ...shared },
    vertexShader: def.vertexShader,
    fragmentShader: def.fragmentShader,
    transparent: true,
    blending: opts.blending ?? NormalBlending,
    depthWrite: opts.depthWrite ?? false,
    depthTest: opts.depthTest ?? true,
    side: opts.side ?? DoubleSide,
  });
}

/**
 * Truncated-pyramid prism resting on y = 0. `aFaceUv` spans -1..1 on every face and `aFace`
 * marks the lit top so the shader can draw exact rims without textures.
 */
export function crystalGeometry(w: number, h: number, d: number, bevel: number): BufferGeometry {
  const x0 = w / 2;
  const z0 = d / 2;
  const x1 = x0 - bevel;
  const z1 = z0 - bevel;
  const quads: Array<{ p: number[][]; top: boolean }> = [
    { top: true, p: [[-x1, h, z1], [x1, h, z1], [x1, h, -z1], [-x1, h, -z1]] },
    { top: false, p: [[-x0, 0, z0], [x0, 0, z0], [x1, h, z1], [-x1, h, z1]] },
    { top: false, p: [[x0, 0, -z0], [-x0, 0, -z0], [-x1, h, -z1], [x1, h, -z1]] },
    { top: false, p: [[x0, 0, z0], [x0, 0, -z0], [x1, h, -z1], [x1, h, z1]] },
    { top: false, p: [[-x0, 0, -z0], [-x0, 0, z0], [-x1, h, z1], [-x1, h, -z1]] },
  ];
  const pos: number[] = [];
  const nor: number[] = [];
  const fuv: number[] = [];
  const face: number[] = [];
  const index: number[] = [];
  const corner = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const a = new Vector3();
  const b = new Vector3();
  for (const q of quads) {
    const base = pos.length / 3;
    a.fromArray(q.p[1]).sub(b.fromArray(q.p[0]));
    const n = a.clone().cross(b.fromArray(q.p[3]).sub(new Vector3().fromArray(q.p[0]))).normalize();
    q.p.forEach((p, i) => {
      pos.push(...p);
      nor.push(n.x, n.y, n.z);
      fuv.push(...corner[i]);
      face.push(q.top ? 1 : 0);
    });
    index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('aFaceUv', new BufferAttribute(new Float32Array(fuv), 2));
  g.setAttribute('aFace', new BufferAttribute(new Float32Array(face), 1));
  g.setIndex(index);
  return g;
}

/** Unit ribbon in the XZ plane: x ∈ ±0.5, head at z = 0 (uv.y 0) and tail at z = -1 (uv.y 1). */
export function ribbonGeometry(): BufferGeometry {
  const g = new PlaneGeometry(1, 1);
  g.rotateX(-Math.PI / 2);
  g.translate(0, 0, -0.5);
  return g;
}

const M = new Matrix4();
const P = new Vector3();
const Q = new Quaternion();
const S = new Vector3();
const Z_AXIS = new Vector3(0, 0, 1);

/** Fixed-capacity instanced mesh refilled every frame without allocating. */
export class InstancePool {
  readonly mesh: InstancedMesh;
  private readonly color: InstancedBufferAttribute;
  private readonly state: InstancedBufferAttribute;
  private n = 0;

  constructor(geometry: BufferGeometry, material: ShaderMaterial, private readonly capacity: number, order: number) {
    this.color = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.state = new InstancedBufferAttribute(new Float32Array(capacity * 2), 2);
    this.color.setUsage(DynamicDrawUsage);
    this.state.setUsage(DynamicDrawUsage);
    geometry.setAttribute('aColor', this.color);
    geometry.setAttribute('aState', this.state);
    this.mesh = new InstancedMesh(geometry, material, capacity);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    this.mesh.count = 0;
  }

  begin(): void {
    this.n = 0;
  }

  add(
    x: number, y: number, z: number, sx: number, sy: number, sz: number,
    roll: number, color: Color, glow: number, alpha: number,
  ): void {
    if (this.n >= this.capacity || alpha <= 0.004) return;
    const i = this.n++;
    M.compose(P.set(x, y, z), Q.setFromAxisAngle(Z_AXIS, roll), S.set(sx, sy, sz));
    M.toArray(this.mesh.instanceMatrix.array, i * 16);
    color.toArray(this.color.array, i * 3);
    this.state.array[i * 2] = glow;
    this.state.array[i * 2 + 1] = alpha;
  }

  end(): void {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n === 0) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.color.needsUpdate = true;
    this.state.needsUpdate = true;
  }
}

/** Ring-buffer of GPU-animated sparks: CPU cost only at spawn time. */
export class SparkPool {
  readonly points: Points<BufferGeometry, ShaderMaterial>;
  private readonly attrs: BufferAttribute[];
  private next = 0;
  private dirty = false;

  constructor(private readonly capacity: number) {
    const g = new BufferGeometry();
    const make = (name: string): BufferAttribute => {
      const a = new BufferAttribute(new Float32Array(capacity * 3), 3);
      a.setUsage(DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    };
    this.attrs = [make('position'), make('aVelocity'), make('aColor'), make('aLife')];
    this.attrs[3].array.fill(-1e6);
    this.points = new Points(g, stageMaterial(SparkShader, { uTime: { value: 0 }, uPixel: { value: 720 } }, { blending: AdditiveBlending }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 60;
  }

  emit(
    now: number, x: number, y: number, z: number, color: Color,
    count: number, power: number, spread: number, size: number, life: number,
  ): void {
    const [pos, vel, col, lif] = this.attrs;
    for (let i = 0; i < count; i++) {
      const k = this.next;
      this.next = (k + 1) % this.capacity;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * power;
      pos.setXYZ(k, x + (Math.random() - 0.5) * spread, y, z + (Math.random() - 0.5) * 0.5);
      vel.setXYZ(k, Math.cos(a) * r, (0.35 + Math.random() * 0.95) * power, Math.sin(a) * r * 0.7);
      col.setXYZ(k, color.r, color.g, color.b);
      lif.setXYZ(k, now, life * (0.55 + Math.random() * 0.6), size * (0.5 + Math.random() * 0.9));
    }
    this.dirty = true;
  }

  update(now: number, pixelHeight: number): void {
    const u = this.points.material.uniforms;
    u.uTime.value = now;
    u.uPixel.value = pixelHeight;
    if (!this.dirty) return;
    this.dirty = false;
    for (const a of this.attrs) a.needsUpdate = true;
  }
}

export class RingPool {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly ring: InstancedBufferAttribute;
  private readonly origin: InstancedBufferAttribute;
  private readonly color: InstancedBufferAttribute;
  private next = 0;

  constructor(private readonly capacity: number) {
    const quad = new PlaneGeometry(1, 1);
    const g = new InstancedBufferGeometry();
    g.index = quad.index;
    g.setAttribute('position', quad.getAttribute('position'));
    this.ring = new InstancedBufferAttribute(new Float32Array(capacity * 4).fill(-1e6), 4);
    this.origin = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.color = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    g.setAttribute('aRing', this.ring);
    g.setAttribute('aOrigin', this.origin);
    g.setAttribute('aColor', this.color);
    g.instanceCount = capacity;
    this.mesh = new Mesh(g, stageMaterial(ShockRingShader, { uTime: { value: 0 } }, { blending: AdditiveBlending }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 58;
  }

  emit(birth: number, x: number, y: number, z: number, color: Color, radius: number, life: number, upright: boolean): void {
    const k = this.next;
    this.next = (k + 1) % this.capacity;
    this.ring.setXYZW(k, birth, life, radius, upright ? 1 : 0);
    this.origin.setXYZ(k, x, y, z);
    this.color.setXYZ(k, color.r, color.g, color.b);
    this.ring.needsUpdate = true;
    this.origin.needsUpdate = true;
    this.color.needsUpdate = true;
  }

  update(now: number): void {
    this.mesh.material.uniforms.uTime.value = now;
  }
}
