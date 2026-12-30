import {
  AdditiveBlending, Color, EdgesGeometry, Group, InstancedMesh, LineBasicMaterial, LineSegments,
  Matrix4, Mesh, MeshBasicMaterial, OctahedronGeometry, PlaneGeometry, Quaternion, ShaderMaterial,
  TetrahedronGeometry, TorusGeometry, Vector3,
} from 'three';
import { stageMaterial } from './pools';
import { PrismCrystalShader, type StageUniforms } from './shaders';

const SHARDS = 26;
const WHITE = new Color(1, 1, 1);

/** Hovering crystal: refractive octahedron, white-hot core, orbit rings and a shard belt. */
export class Centerpiece {
  readonly group = new Group();
  private readonly crystal = new Group();
  private readonly glass: ShaderMaterial;
  private readonly edgeMat = new LineBasicMaterial({ transparent: true, blending: AdditiveBlending, depthWrite: false });
  private readonly ringMats: MeshBasicMaterial[] = [];
  private readonly rings: Mesh[] = [];
  private readonly core: Mesh<OctahedronGeometry, MeshBasicMaterial>;
  private readonly halo: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly shards: InstancedMesh;
  private readonly m = new Matrix4();
  private readonly p = new Vector3();
  private readonly q = new Quaternion();
  private readonly s = new Vector3();
  private readonly axis = new Vector3();

  constructor(shared: StageUniforms) {
    this.glass = stageMaterial(PrismCrystalShader, { ...shared, uDim: { value: 1 } });
    const body = new OctahedronGeometry(1, 0);
    body.scale(0.82, 1.42, 0.82);
    const shell = new Mesh(body, this.glass);
    shell.renderOrder = 22;
    const edges = new LineSegments(new EdgesGeometry(body), this.edgeMat);
    edges.renderOrder = 23;

    const innerGeo = new OctahedronGeometry(1, 0);
    innerGeo.scale(0.3, 0.52, 0.3);
    this.core = new Mesh(innerGeo, new MeshBasicMaterial({ transparent: true, blending: AdditiveBlending, depthWrite: false }));
    this.core.renderOrder = 21;
    const innerEdge = new OctahedronGeometry(1, 0);
    innerEdge.scale(0.54, 0.94, 0.54);
    const cage = new LineSegments(new EdgesGeometry(innerEdge), this.edgeMat);
    cage.rotation.y = Math.PI / 4;
    cage.renderOrder = 22;
    this.crystal.add(shell, edges, this.core, cage);

    for (let i = 0; i < 3; i++) {
      const mat = new MeshBasicMaterial({ transparent: true, blending: AdditiveBlending, depthWrite: false });
      const arc = i === 1 ? Math.PI * 1.55 : Math.PI * 2;
      const ring = new Mesh(new TorusGeometry(1.42 + i * 0.27, i === 1 ? 0.016 : 0.008, 6, 128, arc), mat);
      ring.renderOrder = 24;
      this.ringMats.push(mat);
      this.rings.push(ring);
      this.group.add(ring);
    }

    this.shards = new InstancedMesh(new TetrahedronGeometry(1, 0), this.glass, SHARDS);
    this.shards.renderOrder = 22;
    this.shards.frustumCulled = false;

    this.halo = new Mesh(
      new PlaneGeometry(6.4, 6.4),
      new ShaderMaterial({
        uniforms: { uPrimary: shared.uPrimary, uSecondary: shared.uSecondary, uBeat: shared.uBeat, uDim: this.glass.uniforms.uDim },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: /* glsl */ `
          varying vec2 vUv; uniform vec3 uPrimary, uSecondary; uniform float uBeat, uDim;
          void main(){
            float r = length(vUv * 2.0 - 1.0);
            float fall = smoothstep(1.0, 0.2, r);
            vec3 c = mix(uSecondary, uPrimary, smoothstep(0.0, 0.5, r)) * exp(-r * 4.2) * (0.34 + 0.16 * uBeat);
            gl_FragColor = vec4(c * fall * uDim, 1.0);
          }`,
        transparent: true, blending: AdditiveBlending, depthWrite: false,
      }),
    );
    this.halo.renderOrder = 20;
    this.group.add(this.halo, this.crystal, this.shards);
  }

  update(time: number, beat: number, energy: number, dim: number, primary: Color, secondary: Color, accent: Color): void {
    this.glass.uniforms.uDim.value = dim;
    this.crystal.rotation.set(Math.sin(time * 0.31) * 0.14, time * 0.42, Math.sin(time * 0.23) * 0.1);
    this.crystal.scale.setScalar(1 + beat * 0.035);
    this.edgeMat.color.copy(primary).lerp(WHITE, 0.25).multiplyScalar((0.8 + beat * 0.6) * dim);
    this.core.material.color.copy(accent).lerp(WHITE, 0.4).multiplyScalar((0.55 + beat * 0.6 + energy * 0.3) * dim);

    const tilt = [1.32, 1.12, 1.52];
    for (let i = 0; i < 3; i++) {
      const dir = i === 1 ? -1 : 1;
      this.rings[i].rotation.set(tilt[i] + Math.sin(time * 0.2 + i) * 0.12, Math.sin(time * 0.17 + i * 2) * 0.24, time * (0.22 + i * 0.09) * dir);
      this.ringMats[i].color.copy(i === 1 ? accent : i === 0 ? primary : secondary).multiplyScalar((0.75 + energy * 0.5) * dim);
    }

    for (let i = 0; i < SHARDS; i++) {
      const f = i / SHARDS;
      const wob = Math.sin(i * 12.9) * 0.5;
      const a = f * Math.PI * 2 + time * (0.16 + 0.03 * wob);
      const r = 1.72 + wob * 0.52 + energy * 0.1;
      this.p.set(Math.cos(a) * r, Math.sin(a * 2 + i) * 0.16 + wob * 0.42, Math.sin(a) * r);
      this.axis.set(Math.sin(i * 3.1), Math.cos(i * 1.7), Math.sin(i * 0.7)).normalize();
      this.q.setFromAxisAngle(this.axis, time * (0.5 + f) + i);
      const size = 0.035 + 0.075 * Math.abs(Math.sin(i * 7.3));
      this.m.compose(this.p, this.q, this.s.set(size, size * 1.9, size));
      this.shards.setMatrixAt(i, this.m);
    }
    this.shards.instanceMatrix.needsUpdate = true;
  }
}
