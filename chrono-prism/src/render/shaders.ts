import { Color, Vector2, Vector4, type IUniform } from 'three';

export interface ShaderDef {
  uniforms: Record<string, IUniform>;
  vertexShader: string;
  fragmentShader: string;
}

const COMMON = /* glsl */ `
  #define TAU 6.28318530718
  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  vec3 spectrum(float t) {
    return 0.5 + 0.5 * cos(TAU * (t + vec3(0.0, 0.33, 0.67)));
  }
`;

const WORLD_VERTEX = /* glsl */ `
  varying vec3 vWorld;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

/** Uniform block shared by reference across every stage material. */
export function createStageUniforms() {
  return {
    uTime: { value: 0 },
    uTravel: { value: 0 },
    uSpeed: { value: 1 },
    uBeat: { value: 0 },
    uBeatPhase: { value: 0 },
    uGridSpacing: { value: 7 },
    uBass: { value: 0 },
    uEnergy: { value: 0 },
    uOverdrive: { value: 0 },
    uSectionIntensity: { value: 0.3 },
    uStage: { value: 0 },
    uRails: { value: 0 },
    uHit: { value: 0 },
    uSlam: { value: 0 },
    uPrimary: { value: new Color('#26f7ff') },
    uSecondary: { value: new Color('#ff3fb4') },
    uAccent: { value: new Color('#ffd166') },
    uBgDeep: { value: new Color('#040718') },
    uFog: { value: new Color('#0a0f2e') },
    uLanes: { value: new Vector4() },
  } satisfies Record<string, IUniform>;
}
export type StageUniforms = ReturnType<typeof createStageUniforms>;

const STAGE_DECL = /* glsl */ `
  uniform float uTime, uTravel, uSpeed, uBeat, uBeatPhase, uGridSpacing, uBass, uEnergy;
  uniform float uOverdrive, uSectionIntensity, uStage, uRails, uHit, uSlam;
  uniform vec3 uPrimary, uSecondary, uAccent, uBgDeep, uFog;
  uniform vec4 uLanes;
`;

export const WarpTunnelShader: ShaderDef = {
  uniforms: createStageUniforms(),
  vertexShader: WORLD_VERTEX,
  fragmentShader: /* glsl */ `
    ${STAGE_DECL}
    ${COMMON}
    varying vec3 vWorld;
    varying vec2 vUv;

    // xy: offset from hex centre, zw: cell id
    vec4 hexCell(vec2 p) {
      vec2 s = vec2(1.0, 1.7320508);
      vec4 c = floor(vec4(p, p - vec2(0.5, 1.0)) / s.xyxy) + 0.5;
      vec4 h = vec4(p - c.xy * s, p - (c.zw + 0.5) * s);
      return dot(h.xy, h.xy) < dot(h.zw, h.zw) ? vec4(h.xy, c.xy) : vec4(h.zw, c.zw + 0.5);
    }
    float hexDist(vec2 p) {
      p = abs(p);
      return max(dot(p, vec2(0.5, 0.8660254)), p.x);
    }

    void main() {
      float depth = -vWorld.z;
      vec2 rel = vWorld.xy - vec2(0.0, 3.0);
      float ang = atan(rel.y, rel.x) / TAU + 0.5;
      float along = depth + uTravel;

      float fogNear = smoothstep(-6.0, 34.0, depth);
      float fogFar = exp(-max(depth - 40.0, 0.0) * 0.0125);

      // slow spiral twist gives the walls life without moving the horizon
      float twist = along * 0.0016;
      const float N = 26.0;
      vec2 hp = vec2(fract(ang + twist) * N, along / 5.6);
      vec4 hex = hexCell(hp);
      vec2 id = vec2(mod(hex.z, N), hex.w);
      float d = 0.5 - hexDist(hex.xy);
      float px = clamp(fwidth(hp.y) * 1.2, 0.004, 0.6);
      float wire = 1.0 - smoothstep(0.006, 0.006 + px + 0.008, d);
      wire *= 1.0 - smoothstep(0.18, 0.55, px);
      float halo = exp(-d * 13.0);

      // slow energy fronts light up patches of the lattice, the rest stays in the void
      float flowA = sin(ang * TAU * 2.0 + along * 0.052 - uTime * 0.35);
      float flowB = sin(ang * TAU * 3.0 - along * 0.031 + uTime * 0.22);
      float zone = smoothstep(0.15, 1.5, flowA + flowB);
      float rnd = hash21(id);
      float twinkle = 0.5 + 0.5 * sin(uTime * (0.6 + rnd * 2.2) + rnd * 40.0);
      float lit = smoothstep(0.80 - uEnergy * 0.16, 1.0, rnd) * twinkle;

      // concentric energy rings
      float rp = along / 22.0;
      float ringId = floor(rp + 0.5); // constant across the whole ring, unlike floor(rp)
      float rf = abs(fract(rp) - 0.5);
      float rAA = clamp(fwidth(rp), 0.001, 0.25);
      float major = smoothstep(0.494 - rAA * 2.2, 0.497, rf);
      float ringGlow = exp(-(0.5 - rf) * 34.0);
      float da = abs(fract(ang * 24.0 + ringId * 0.37 + uTime * 0.03) - 0.5);
      float dash = 1.0 - smoothstep(0.33, 0.35, da);

      // shock wave racing down the tunnel on every beat
      float front = (1.0 - uBeat) * 190.0 - 6.0;
      float wave = exp(-abs(depth - front) * 0.11) * uBeat;

      vec3 lineCol = mix(uPrimary, uSecondary, 0.5 + 0.5 * sin(ang * TAU * 2.0 + along * 0.02));
      vec3 ringCol = mix(uPrimary, uAccent, step(2.5, mod(ringId, 4.0)));
      vec3 prism = spectrum(ang * 2.0 + along * 0.012 - uTime * 0.25);
      lineCol = mix(lineCol, prism * lineCol * 1.6 + prism * 0.18, uOverdrive * 0.7);
      ringCol = mix(ringCol, prism.gbr, uOverdrive * 0.6);

      float drive = 0.30 + 0.45 * uSectionIntensity + 0.35 * uEnergy;
      vec3 col = mix(uBgDeep, uFog, smoothstep(10.0, 120.0, depth)) * 0.9;
      col += lineCol * wire * (0.05 + (0.10 + 0.85 * zone) * drive);
      col += lineCol * halo * (0.012 + 0.07 * zone) * drive;
      col += lineCol * lit * (0.05 + 0.20 * uEnergy) * smoothstep(0.02, 0.2, d);
      col += ringCol * (major * 0.85 * dash + ringGlow * 0.16) * drive;
      col += mix(uPrimary, uSecondary, uBeat) * wave * (0.10 + wire * 1.4) * (0.35 + uBass);

      // keep the lower half calmer so the highway owns the contrast
      col *= mix(0.4, 1.0, smoothstep(-0.55, 0.3, rel.y / 26.0));
      col *= fogNear * mix(0.25, 1.0, fogFar);
      col += uFog * (1.0 - fogFar) * 0.9;
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

/** Light gate at the vanishing point. */
export const HorizonPortalShader: ShaderDef = {
  uniforms: createStageUniforms(),
  vertexShader: WORLD_VERTEX,
  fragmentShader: /* glsl */ `
    ${STAGE_DECL}
    ${COMMON}
    varying vec3 vWorld;
    varying vec2 vUv;
    void main() {
      vec2 p = vUv * 2.0 - 1.0;
      float r = length(p);
      float a = atan(p.y, p.x) / TAU;
      float pulse = 0.55 + 0.35 * uBass + 0.25 * uBeat;
      float core = exp(-r * r * 11.0);
      float ring = 0.0;
      for (int i = 0; i < 3; i++) {
        float fi = float(i);
        float rr = 0.30 + fi * 0.155 + 0.012 * uBeat;
        float seg = step(0.12 + fi * 0.1, fract(a * (6.0 + fi * 3.0) + uTime * (0.05 + 0.04 * fi) * (mod(fi, 2.0) * 2.0 - 1.0)));
        ring += (exp(-abs(r - rr) * 90.0) * 0.75 * seg + exp(-abs(r - rr) * 20.0) * 0.10) / (1.0 + fi * 0.8);
      }
      float rays = pow(max(0.5 + 0.5 * sin(a * TAU * 18.0 + uTime * 0.4), 0.0), 6.0) * exp(-r * 4.6) * 0.35;
      vec3 c1 = mix(uPrimary, spectrum(a + uTime * 0.1), uOverdrive * 0.7);
      vec3 c2 = mix(uSecondary, spectrum(a + 0.5), uOverdrive * 0.7);
      vec3 col = c2 * core * 0.34 * pulse + mix(c1, c2, smoothstep(0.25, 0.65, r)) * ring * pulse + c1 * rays * pulse;
      col *= smoothstep(1.0, 0.7, r) * (0.5 + 0.4 * uSectionIntensity);
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

export const HighwayGlassShader: ShaderDef = {
  uniforms: createStageUniforms(),
  vertexShader: WORLD_VERTEX,
  fragmentShader: /* glsl */ `
    ${STAGE_DECL}
    ${COMMON}
    varying vec3 vWorld;
    varying vec2 vUv;
    const float HALF = 3.8;
    const float LANE = 1.9;

    float hairline(float dist, float width) {
      float aa = fwidth(dist) + 0.0005;
      return 1.0 - smoothstep(width, width + aa, dist);
    }

    void main() {
      float x = vWorld.x;
      float z = vWorld.z;
      float ax = abs(x);
      float depth = clamp(-z / 62.0, 0.0, 1.0);
      vec3 view = normalize(cameraPosition - vWorld);
      float fres = pow(1.0 - clamp(view.y, 0.0, 1.0), 4.0);

      vec3 edgeCol = mix(mix(uPrimary, uSecondary, smoothstep(-HALF, HALF, x)), spectrum(z * 0.02 + uTime * 0.4), uOverdrive * 0.65);

      // obsidian body with a soft mirrored horizon
      vec3 col = uBgDeep * 0.55 + vec3(0.003, 0.004, 0.010);
      col += mix(uFog, uSecondary * 0.35, 0.35) * fres * 0.32;
      float mirror = exp(-abs(x) * 0.55) * smoothstep(0.35, 1.0, depth);
      col += uPrimary * mirror * (0.05 + 0.12 * uBass);

      // alternate lane tint
      float lane = floor((x + HALF) / LANE);
      float outer = step(0.5, lane) * step(lane, 2.5);
      col += mix(vec3(0.0, 0.020, 0.028), vec3(0.018, 0.004, 0.030), outer) * (1.0 - depth * 0.7);

      // pressed lanes flood with light from the judgment line outward
      vec4 sel = vec4(equal(vec4(lane), vec4(0.0, 1.0, 2.0, 3.0)));
      float press = dot(sel, uLanes);
      float lx = abs(fract((x + HALF) / LANE) - 0.5) * 2.0;
      vec3 laneCol = mix(vec3(0.01, 0.62, 1.0), vec3(0.42, 0.07, 1.0), outer);
      float beam = exp(-max(-z, 0.0) * 0.17) * smoothstep(6.0, 0.0, z);
      col += laneCol * press * beam * (0.045 + 0.26 * lx * lx * lx);

      // beat grid: locked to the notes, line k reaches z = 0 exactly on the beat
      float g = z / uGridSpacing - uBeatPhase;
      float gd = abs(fract(g + 0.5) - 0.5) * uGridSpacing;
      float beatLine = hairline(gd, 0.035);
      float beatGlow = exp(-gd * 2.6);
      float g4 = g * 4.0;
      float gd4 = abs(fract(g4 + 0.5) - 0.5) * uGridSpacing * 0.25;
      float subLine = hairline(gd4, 0.012);
      float fade = (1.0 - smoothstep(0.35, 0.95, depth)) * smoothstep(5.0, 0.5, z);
      col += edgeCol * (beatLine * 0.22 + beatGlow * 0.030 + subLine * 0.045) * fade;

      // lane separators and Fresnel-lit outer edges
      float sep = min(abs(x), abs(ax - LANE));
      col += mix(edgeCol, vec3(1.0), 0.2) * hairline(sep, 0.018) * (0.24 + 0.2 * uBeat) * (1.0 - depth * 0.55);
      float ed = HALF - ax;
      col += edgeCol * (hairline(ed, 0.055) * 2.0 + exp(-ed * 6.5) * (0.16 + 0.26 * uBass)) * (1.0 - depth * 0.35);

      col += vec3(1.0, 0.55, 0.08) * uSlam * exp(-abs(z) * 0.2) * 0.30;

      float alpha = mix(0.975, 0.80, fres) * smoothstep(1.0, 0.86, depth) * smoothstep(6.5, 3.0, z);
      gl_FragColor = vec4(col, alpha * mix(0.72, 1.0, uStage));
    }
  `,
};

/** Judgment bar: strip in the lane plane, vUv.x spans the highway. */
export const JudgeBarShader: ShaderDef = {
  uniforms: createStageUniforms(),
  vertexShader: WORLD_VERTEX,
  fragmentShader: /* glsl */ `
    ${STAGE_DECL}
    ${COMMON}
    varying vec3 vWorld;
    varying vec2 vUv;
    void main() {
      float y = abs(vUv.y * 2.0 - 1.0);
      float lane = floor(vUv.x * 4.0);
      float outer = step(0.5, lane) * step(lane, 2.5);
      vec4 sel = vec4(equal(vec4(lane), vec4(0.0, 1.0, 2.0, 3.0)));
      float press = dot(sel, uLanes);
      float lx = abs(fract(vUv.x * 4.0) - 0.5) * 2.0;
      vec3 laneCol = mix(vec3(0.02, 0.70, 1.0), vec3(0.50, 0.12, 1.0), outer);
      float core = smoothstep(0.17, 0.06, y);
      float frame = smoothstep(0.56, 0.62, y) * smoothstep(0.74, 0.68, y);
      float bracket = frame * smoothstep(0.62, 0.70, lx) * step(lx, 0.94);
      float glow = exp(-y * 5.0);
      vec3 hot = mix(vec3(0.85, 0.97, 1.0), spectrum(vUv.x + uTime * 0.5), uOverdrive * 0.6);
      vec3 col = hot * core * (1.05 + 0.35 * uBeat + 0.7 * uHit);
      col += laneCol * (glow * (0.30 + 0.25 * uBeat + 1.1 * press) + bracket * (0.7 + press));
      col += vec3(1.0, 0.7, 0.2) * glow * uSlam * 1.4;
      float a = clamp(core + glow * 0.7 + bracket, 0.0, 1.0);
      gl_FragColor = vec4(col * uStage, a * uStage);
    }
  `,
};

const INSTANCE_VERTEX_HEAD = /* glsl */ `
  attribute vec3 aColor;
  attribute vec2 aState; // x: glow boost, y: opacity
  varying vec3 vColor;
  varying vec2 vState;
`;

/** Bevelled crystal prism. Geometry supplies aFace (0 side, 1 top) and aEdge (world-unit distances to rim). */
export const CrystalNoteShader: ShaderDef = {
  uniforms: createStageUniforms(),
  vertexShader: /* glsl */ `
    ${INSTANCE_VERTEX_HEAD}
    attribute float aFace;
    attribute vec2 aFaceUv;
    varying float vFace;
    varying vec2 vFaceUv;
    varying vec3 vN;
    varying vec3 vWorld;
    void main() {
      vColor = aColor; vState = aState; vFace = aFace; vFaceUv = aFaceUv;
      vN = normal;
      vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
      vWorld = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }
  `,
  fragmentShader: /* glsl */ `
    ${STAGE_DECL}
    ${COMMON}
    varying vec3 vColor;
    varying vec2 vState;
    varying float vFace;
    varying vec2 vFaceUv;
    varying vec3 vN;
    varying vec3 vWorld;
    void main() {
      vec2 d = (1.0 - abs(vFaceUv)) * vec2(0.72, 0.36);
      float edge = min(d.x, d.y);
      float aa = fwidth(edge);
      float rim = 1.0 - smoothstep(0.045, 0.055 + aa, edge);
      float facet = 0.5 + 0.5 * sin((vFaceUv.x * 2.2 + vFaceUv.y * 1.1 + vWorld.x) * 2.4);
      vec3 sheen = vColor * (0.62 + 0.30 * facet) + vColor.brg * 0.06 * facet;
      float coreBar = (1.0 - smoothstep(0.10, 0.16 + aa, abs(vFaceUv.y))) * (1.0 - smoothstep(0.50, 0.56, abs(vFaceUv.x)));
      vec3 top = sheen + vec3(1.0) * rim * 1.5 + mix(vColor, vec3(1.0), 0.75) * coreBar * 1.3;

      // sides: bright front facet, dark flanks to cut the silhouette out of the glow
      float front = clamp(vN.z, 0.0, 1.0);
      float up = vFaceUv.y * 0.5 + 0.5;
      vec3 side = vColor * mix(0.10, 0.60, front) * (0.55 + 0.65 * up);
      side += mix(vColor, vec3(1.0), 0.6) * front * smoothstep(0.86, 0.97, up) * 0.8;

      vec3 col = mix(side, top, vFace) * (1.0 + vState.x);
      gl_FragColor = vec4(col, vState.y);
    }
  `,
};

/** Hold ribbons and rail conduits. uv.x across, uv.y along (0 = head). */
export const EnergyRibbonShader: ShaderDef = {
  uniforms: createStageUniforms(),
  vertexShader: /* glsl */ `
    ${INSTANCE_VERTEX_HEAD}
    varying vec2 vUv;
    varying vec3 vWorld;
    void main() {
      vColor = aColor; vState = aState; vUv = uv;
      vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
      vWorld = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }
  `,
  fragmentShader: /* glsl */ `
    ${STAGE_DECL}
    ${COMMON}
    varying vec3 vColor;
    varying vec2 vState;
    varying vec2 vUv;
    varying vec3 vWorld;
    void main() {
      float x = abs(vUv.x * 2.0 - 1.0);
      float aa = fwidth(x);
      float rim = smoothstep(0.86 - aa, 0.92, x);
      float core = 1.0 - smoothstep(0.07, 0.11 + aa, x);
      float halo = exp(-x * 5.0);
      float flow = pow(max(0.5 + 0.5 * sin(vWorld.z * 1.3 - uTime * 11.0), 0.0), 5.0);
      float hot = vState.x;
      vec3 col = vColor * (0.24 + 0.16 * flow + hot * 0.35);
      col += vColor * halo * (0.55 + 0.4 * flow + hot * 0.6);
      col += mix(vColor, vec3(1.0), 0.8) * core * (0.95 + hot * 0.7);
      col += mix(vColor, vec3(1.0), 0.35) * rim * (0.9 + hot * 0.5);
      float a = clamp(0.42 + halo * 0.3 + core + rim + hot * 0.15, 0.0, 1.0);
      gl_FragColor = vec4(col, a * vState.y);
    }
  `,
};

export const SlamGateShader: ShaderDef = {
  uniforms: createStageUniforms(),
  vertexShader: /* glsl */ `
    ${INSTANCE_VERTEX_HEAD}
    attribute float aFace;
    attribute vec2 aFaceUv;
    varying float vFace;
    varying vec2 vFaceUv;
    varying vec3 vN;
    void main() {
      vColor = aColor; vState = aState; vFace = aFace; vFaceUv = aFaceUv; vN = normal;
      gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    ${STAGE_DECL}
    ${COMMON}
    varying vec3 vColor;
    varying vec2 vState;
    varying float vFace;
    varying vec2 vFaceUv;
    varying vec3 vN;
    void main() {
      float x = vFaceUv.x;
      float side = sign(x);
      // chevrons marching outwards from the centre
      float c = fract(abs(x) * 7.0 - abs(vFaceUv.y) * 0.55 - uTime * 1.6);
      float chev = smoothstep(0.0, 0.08, c) * smoothstep(0.46, 0.38, c);
      vec2 d = (1.0 - abs(vFaceUv)) * vec2(3.7, 0.42);
      float edge = min(d.x, d.y);
      float rim = 1.0 - smoothstep(0.05, 0.06 + fwidth(edge), edge);
      vec3 prism = spectrum(x * 0.35 + uTime * 0.15 + side * 0.05);
      vec3 gold = mix(vColor, vColor * 0.6 + prism * 0.35, 0.35);
      vec3 top = gold * (0.22 + chev * 0.95) + vec3(1.0, 0.95, 0.82) * rim * 1.25;
      float front = clamp(vN.z, 0.0, 1.0);
      vec3 sideCol = gold * mix(0.2, 0.85, front) * (0.6 + 0.4 * vFaceUv.y);
      sideCol += vec3(1.0, 0.9, 0.7) * front * smoothstep(0.7, 0.95, vFaceUv.y);
      gl_FragColor = vec4(mix(sideCol, top, vFace) * (1.0 + vState.x), vState.y);
    }
  `,
};

/** Additive glow quads: slam curtains and chord laser bridges. */
export const GlowQuadShader: ShaderDef = {
  uniforms: createStageUniforms(),
  vertexShader: /* glsl */ `
    ${INSTANCE_VERTEX_HEAD}
    varying vec2 vUv;
    void main() {
      vColor = aColor; vState = aState; vUv = uv;
      gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    varying vec3 vColor;
    varying vec2 vState; // x: 0 = laser line, 1 = curtain rising from the floor
    varying vec2 vUv;
    void main() {
      float y = abs(vUv.y * 2.0 - 1.0);
      float line = smoothstep(0.30, 0.10, y) * 1.1 + exp(-y * 4.0) * 0.55;
      float curtain = pow(clamp(1.0 - vUv.y, 0.0, 1.0), 2.6) * smoothstep(0.0, 0.05, vUv.x) * smoothstep(1.0, 0.95, vUv.x);
      vec3 laser = mix(vColor, vec3(1.0), smoothstep(0.30, 0.0, y) * 0.7) * line;
      gl_FragColor = vec4(mix(laser, vColor * curtain * 0.55, vState.x) * vState.y, 1.0);
    }
  `,
};

export const EqPillarShader: ShaderDef = {
  uniforms: createStageUniforms(),
  vertexShader: /* glsl */ `
    attribute float aLevel;
    varying float vLevel;
    varying vec3 vN;
    varying vec3 vWorld;
    varying vec3 vLocal;
    void main() {
      vLevel = aLevel; vN = normal; vLocal = position;
      vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
      vWorld = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }
  `,
  fragmentShader: /* glsl */ `
    ${STAGE_DECL}
    ${COMMON}
    varying float vLevel;
    varying vec3 vN;
    varying vec3 vWorld;
    varying vec3 vLocal;
    void main() {
      float h = clamp(vLocal.y + 0.5, 0.0, 1.0); // MSAA extrapolates varyings; pow() of a negative is NaN
      vec3 a = mix(uPrimary, uSecondary, clamp(h * 0.9 + vLevel * 0.15, 0.0, 1.0));
      a = mix(a, spectrum(vWorld.z * 0.012 + h * 0.4 + uTime * 0.2), uOverdrive * 0.8);
      vec2 f = abs(vN.x) > 0.5 ? vLocal.zy : (abs(vN.y) > 0.5 ? vLocal.xz : vLocal.xy);
      float e = 0.5 - abs(f.x);
      float rim = 1.0 - smoothstep(0.05, 0.05 + fwidth(e) * 1.5, e);
            float sy = abs(fract(vWorld.y * 2.6) - 0.5);
      float gap = smoothstep(0.34, 0.34 + fwidth(vWorld.y * 2.6), sy) * (1.0 - smoothstep(0.25, 0.7, fwidth(vWorld.y * 2.6)));
      float cap = smoothstep(0.985, 0.995, h) + step(0.5, vN.y);
      vec3 col = uBgDeep * 0.7;
      col += a * pow(h, 2.2) * (0.06 + 0.70 * vLevel) * (1.0 - gap * 0.85);
      col += a * rim * (0.10 + 0.70 * vLevel * h);
      col += mix(a, vec3(1.0), 0.45) * cap * (0.35 + 1.0 * vLevel);
      float fog = exp(-max(-vWorld.z - 6.0, 0.0) * 0.016);
      col = mix(uFog * 0.55, col, fog);
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

/** Speed streaks: two vertices per star, entirely GPU-driven. position = (x, y, seed z), aTip = 0 head / 1 tail. */
export const WarpStarShader: ShaderDef = {
  uniforms: { ...createStageUniforms(), uStretch: { value: 1 } },
  vertexShader: /* glsl */ `
    attribute float aTip;
    attribute float aSeed;
    uniform float uTravel, uStretch, uTime;
    uniform vec3 uPrimary, uSecondary;
    varying vec3 vCol;
    varying float vA;
    ${COMMON}
    void main() {
      float len = 220.0;
      float speed = 0.7 + aSeed * 0.9;
      float z = mod(position.z + uTravel * speed, len) - len + 12.0;
      z -= aTip * uStretch * (0.6 + aSeed);
      vCol = mix(mix(uPrimary, uSecondary, step(0.6, aSeed)), vec3(1.0), 0.35 + 0.4 * fract(aSeed * 7.0));
      vA = (1.0 - aTip) * smoothstep(-205.0, -120.0, z) * smoothstep(12.0, -8.0, z)
         * (0.35 + 0.65 * fract(aSeed * 13.0));
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy, z, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    varying vec3 vCol;
    varying float vA;
    void main() { gl_FragColor = vec4(vCol * vA * 0.9, 1.0); }
  `,
};

export const RailGuideShader: ShaderDef = {
  uniforms: { ...createStageUniforms(), uTint: { value: new Color() }, uPress: { value: 0 } },
  vertexShader: WORLD_VERTEX,
  fragmentShader: /* glsl */ `
    ${STAGE_DECL}
    ${COMMON}
    uniform vec3 uTint;
    uniform float uPress;
    varying vec3 vWorld;
    varying vec2 vUv;
    void main() {
      float x = abs(vUv.x * 2.0 - 1.0);
      float depth = clamp(-vWorld.z / 62.0, 0.0, 1.0);
      float aa = fwidth(x);
      float rim = smoothstep(0.80 - aa, 0.90, x);
      float core = 1.0 - smoothstep(0.03, 0.05 + aa, x);
      float g = vWorld.z / (uGridSpacing * 0.5) - uBeatPhase * 2.0;
      float c = fract(g + x * 0.35);
      float chev = smoothstep(0.90, 0.97, c);
      vec3 tint = mix(uTint, spectrum(vWorld.z * 0.02 + uTime * 0.3), uOverdrive * 0.35);
      float near = exp(-max(-vWorld.z, 0.0) * 0.07) * uPress;
      vec3 col = tint * (rim * 0.62 + core * 0.20 + chev * 0.16 + 0.035 + near * 0.6);
      float a = clamp(rim * 0.8 + core * 0.4 + chev * 0.3 + 0.16 + near * 0.4, 0.0, 1.0);
      a *= smoothstep(1.0, 0.8, depth) * smoothstep(5.0, 2.0, vWorld.z) * uRails;
      gl_FragColor = vec4(col, a);
    }
  `,
};

export const LaneColumnShader: ShaderDef = {
  uniforms: { uTint: { value: new Color() }, uLevel: { value: 0 } },
  vertexShader: WORLD_VERTEX,
  fragmentShader: /* glsl */ `
    uniform vec3 uTint;
    uniform float uLevel;
    varying vec2 vUv;
    void main() {
      float x = abs(vUv.x * 2.0 - 1.0);
      float body = pow(clamp(1.0 - vUv.y, 0.0, 1.0), 2.4) * (0.28 + 0.72 * smoothstep(0.35, 1.0, x)) * smoothstep(1.0, 0.94, x);
      gl_FragColor = vec4(uTint * body * uLevel * 0.36, 1.0);
    }
  `,
};

/** Ballistic spark particles; all motion evaluated on the GPU from spawn data. */
export const SparkShader: ShaderDef = {
  uniforms: { uTime: { value: 0 }, uPixel: { value: 720 } },
  vertexShader: /* glsl */ `
    attribute vec3 aVelocity;
    attribute vec3 aColor;
    attribute vec3 aLife; // birth, duration, size
    uniform float uTime, uPixel;
    varying vec3 vColor;
    varying float vFade;
    void main() {
      float age = uTime - aLife.x;
      float k = age / max(aLife.y, 0.001);
      if (age < 0.0 || k >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
      float drag = (1.0 - exp(-age * 3.2)) / 3.2;
      vec3 p = position + aVelocity * drag + vec3(0.0, -7.5 * age * age, 0.0);
      p.y = abs(p.y);
      vec4 mv = viewMatrix * vec4(p, 1.0);
      vColor = aColor;
      vFade = (1.0 - k) * (1.0 - k);
      gl_PointSize = clamp(aLife.z * uPixel * (0.35 + 0.65 * (1.0 - k)) / max(0.5, -mv.z), 1.0, 90.0);
      gl_Position = projectionMatrix * mv;
    }
  `,
  fragmentShader: /* glsl */ `
    varying vec3 vColor;
    varying float vFade;
    void main() {
      vec2 p = abs(gl_PointCoord * 2.0 - 1.0);
      float dia = p.x + p.y;
      float core = smoothstep(0.55, 0.15, dia);
      float glow = max(0.0, 1.0 - dia);
      gl_FragColor = vec4((mix(vColor, vec3(1.0), core * 0.8) * (core + glow * 0.6)) * vFade * 1.35, 1.0);
    }
  `,
};

/** Expanding shockwave rings. aRing = birth, duration, max radius, facing (0 floor, 1 upright). */
export const ShockRingShader: ShaderDef = {
  uniforms: { uTime: { value: 0 } },
  vertexShader: /* glsl */ `
    attribute vec4 aRing;
    attribute vec3 aOrigin;
    attribute vec3 aColor;
    uniform float uTime;
    varying vec2 vP;
    varying float vK;
    varying vec3 vColor;
    void main() {
      float k = (uTime - aRing.x) / max(aRing.y, 0.001);
      vP = position.xy * 2.0;
      vK = k;
      vColor = aColor;
      if (k < 0.0 || k >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
      float radius = aRing.z * (1.0 - pow(1.0 - k, 3.0)) + 0.2;
      vec2 q = vP * radius;
      vec3 p = aOrigin + (aRing.w > 0.5 ? vec3(q, 0.0) : vec3(q.x, 0.0, q.y));
      gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    varying vec2 vP;
    varying float vK;
    varying vec3 vColor;
    void main() {
      float r = length(vP);
      float ring = exp(-abs(r - 0.92) * mix(34.0, 95.0, vK));
      float inner = smoothstep(0.35, 0.92, r) * step(r, 0.92) * 0.07;
      float fade = (1.0 - vK) * (1.0 - vK);
      gl_FragColor = vec4(mix(vColor, vec3(1.0), ring * 0.45) * (ring * 0.9 + inner) * fade, 1.0);
    }
  `,
};

/** Refractive-looking crystal for the centrepiece and its orbiting shards. */
export const PrismCrystalShader: ShaderDef = {
  uniforms: { ...createStageUniforms(), uDim: { value: 1 } },
  vertexShader: /* glsl */ `
    varying vec3 vN;
    varying vec3 vWorld;
    varying vec3 vObj;
    void main() {
      vObj = position;
      vec4 p = vec4(position, 1.0);
      vec3 n = normal;
      #ifdef USE_INSTANCING
        p = instanceMatrix * p;
        n = mat3(instanceMatrix) * n;
      #endif
      vN = normalize(mat3(modelMatrix) * n);
      vec4 w = modelMatrix * p;
      vWorld = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }
  `,
  fragmentShader: /* glsl */ `
    ${STAGE_DECL}
    ${COMMON}
    uniform float uDim;
    varying vec3 vN;
    varying vec3 vWorld;
    varying vec3 vObj;
    // procedural studio environment: soft-box strips in palette colours
    vec3 env(vec3 d) {
      vec3 c = mix(uBgDeep * 1.5, uFog * 2.2, d.y * 0.5 + 0.5);
      float strip = smoothstep(0.80, 0.98, sin(d.y * 7.0 + d.x * 3.0 + uTime * 0.35));
      float strip2 = smoothstep(0.86, 1.0, sin(d.x * 9.0 - d.y * 4.0 - uTime * 0.22));
      c += uPrimary * strip * 1.1 + uSecondary * strip2 * 1.2;
      c += uAccent * pow(max(dot(d, normalize(vec3(0.4, 0.8, 0.3))), 0.0), 24.0) * 1.8;
      return c;
    }
    void main() {
      vec3 v = normalize(vWorld - cameraPosition);
      vec3 n = normalize(vN);
      if (!gl_FrontFacing) n = -n;
      float ndv = clamp(-dot(v, n), 0.0, 1.0);
      float fres = pow(1.0 - ndv, 2.6);
      vec3 refl = env(reflect(v, n));
      // dispersion: each channel refracts at its own index
      vec3 refr = vec3(env(refract(v, n, 0.70)).r, env(refract(v, n, 0.66)).g, env(refract(v, n, 0.62)).b);
      vec3 irid = spectrum(ndv * 1.1 + vObj.y * 0.25 + uTime * 0.05);
      vec3 tint = mix(uPrimary, uSecondary, 0.5 + 0.5 * vObj.y);
      vec3 col = refr * 0.50 + refl * (0.12 + 0.6 * fres);
      col += irid * tint * (0.10 + 0.55 * fres);
      col += tint * fres * (0.45 + 0.6 * uBeat);
      gl_FragColor = vec4(col * uDim, clamp(0.62 + fres * 0.4, 0.0, 1.0) * uDim);
    }
  `,
};

export const CyberPostShader: ShaderDef = {
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new Vector2(1280, 720) },
    uTime: { value: 0 },
    uBass: { value: 0 },
    uSlamFlash: { value: 0 },
    uOverdrive: { value: 0 },
    uMotion: { value: 1 },
    uPrimary: { value: new Color('#26f7ff') },
    uSecondary: { value: new Color('#ff3fb4') },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uTime, uBass, uSlamFlash, uOverdrive, uMotion;
    uniform vec3 uPrimary, uSecondary;
    varying vec2 vUv;
    ${COMMON}
    void main() {
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);
      // radial split: zero at the centre so notes stay razor sharp while playing
      float amt = (0.0030 + 0.006 * smoothstep(0.5, 1.0, uBass) + 0.022 * uSlamFlash + 0.003 * uOverdrive) * uMotion;
      vec2 off = c * r2 * amt * 4.0 + c * uSlamFlash * 0.006 * uMotion;
      vec3 col = vec3(
        texture2D(tDiffuse, vUv + off).r,
        texture2D(tDiffuse, vUv).g,
        texture2D(tDiffuse, vUv - off).b
      );

      // pre-tonemap grade: ACES bleeds saturation out of neon, so put it back first
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = max(mix(vec3(luma), col, 1.42), 0.0);
      col = mix(col, col * smoothstep(0.0, 0.22, luma + max(col.r, max(col.g, col.b))), 0.45);

      float scan = 0.5 + 0.5 * sin(vUv.y * uResolution.y * 2.0944);
      col *= 1.0 - 0.035 * scan;
      float sheen = exp(-abs(fract(vUv.y * 0.5 - uTime * 0.045) - 0.5) * 60.0);
      col += col * sheen * 0.10;

      // overdrive: prismatic aura hugging the frame
      vec2 q = min(vUv, 1.0 - vUv) * vec2(uResolution.x / uResolution.y, 1.0);
      float border = min(q.x, q.y);
      float ang = atan(c.y, c.x) / TAU;
      vec3 aura = spectrum(ang * 2.0 - uTime * 0.35);
      float wob = 0.85 + 0.15 * sin(ang * TAU * 6.0 + uTime * 5.0);
      col += aura * uOverdrive * (exp(-border * 48.0 * wob) * 0.42 + exp(-border * 11.0) * 0.045);

      col += mix(uPrimary, vec3(1.0, 0.85, 0.5), 0.6) * uSlamFlash * 0.05;
      col *= 1.0 - smoothstep(0.16, 0.62, r2) * 0.62;
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};
