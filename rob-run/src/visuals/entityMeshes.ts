import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CITY_LAYOUT, buildStaticColliders } from '../world/cityLayout';
import type {
  AABB,
  CarTuningState,
  CasinoState,
  JugglerMachineState,
  NpcArchetype,
  Vec3,
  GameEvent,
  GameSnapshot,
  HelicopterState,
  MapId,
  NpcRole,
  NpcState,
  PlayerState,
  SecurityCameraState,
  SmokeCloudState,
  VehicleState,
  WeaponId
} from '../types/contracts';
import {
  CARD_TABLES, CASINO_SPOTS, Dolubako, JUGGLER_SEAT, jugglerEjectButton, jugglerInlet, jugglerLeverKnob, jugglerStopButton, rouletteChipSpot, shimmerMedals, slotLeverKnob, visualGroundY
} from './cityBuilder';
import {
  HEAD, MaterialLibrary, PartBuilder, SUPPRESSOR_LENGTH, buildPistol, buildRifle, buildShotgun, buildSmg, buildSuppressor, clamp01, damp, eyeSlotRim,
  faceUv, headSurface, profile, surfaceGeometry, trunkSurface, trunkUv
} from './materials';

/** Map the entity layer is currently drawing; decides which ground profile rigs stand on. */
let activeMap: MapId = 'home';
const groundAt = (x: number, z: number): number => visualGroundY(x, z, activeMap);

/*
 * All rigs are modelled facing local -Z with +X on their right, so `rotation.y = yaw`
 * matches the shared contract. A limb hangs along -Y; positive rotation.x swings it forward.
 */

/* ------------------------------------------------------------------ */
/* Humanoid rig                                                        */
/* ------------------------------------------------------------------ */

const HIP_Y = 0.92;
const THIGH = 0.43;
const SHOULDER_Y = 0.5;
const UPPER_ARM = 0.27;
const FORE_ARM = 0.25;
const reachPoint = new THREE.Vector3();

interface HumanLook {
  key: string;
  skin: number;
  hair: number;
  longHair?: boolean;
  top: number;
  under: number;
  sleeve: number;
  shortSleeve?: boolean;
  pants: number;
  shorts?: boolean;
  shoes: number;
  build?: Physique;
  dressTorso?: (pb: PartBuilder) => void;
  dressHead?: (pb: PartBuilder) => void;
  /** Fitted bodice and a softer face instead of shirt, belt and the stock head. */
  gown?: boolean;
  /** Replaces the stock haircut. */
  dressHair?: (pb: PartBuilder) => void;
}

/** Girth relative to an ordinary build. Joint heights stay put, so every pose still fits. */
interface Physique {
  trunk: number;
  depth: number;
  arm: number;
  leg: number;
}

interface HumanGeometry {
  torso: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  upperArm: THREE.BufferGeometry;
  foreArm: THREE.BufferGeometry;
  thigh: THREE.BufferGeometry;
  shin: THREE.BufferGeometry;
}

function buildHead(pb: PartBuilder, look: HumanLook): void {
  pb.cyl(look.skin, 0, 0.03, 0.005, 0.052, 0.06, 0.12, 10);
  pb.sphere(look.skin, 0, 0.18, 0, 0.122, 0.9, 1.12, 1, 28);
  pb.sphere(look.skin, 0, 0.115, -0.03, 0.078, 0.95, 0.8, 1, 20);
  pb.box(look.skin, 0, 0.165, -0.124, 0.026, 0.045, 0.034);
  for (const s of [-1, 1]) {
    pb.sphere(0xffffff, s * 0.042, 0.195, -0.108, 0.018, 1, 0.8, 0.6, 12);
    pb.sphere(0x221a16, s * 0.042, 0.195, -0.118, 0.01, 1, 1, 0.7, 10);
    // Upper lids and nostril wings catch the light a face needs
    pb.sphere(look.skin, s * 0.042, 0.203, -0.106, 0.02, 1.05, 0.55, 0.72, 12);
    pb.sphere(look.skin, s * 0.013, 0.147, -0.132, 0.0105, 1, 0.8, 1, 8);
    pb.box(look.hair, s * 0.043, 0.224, -0.114, 0.042, 0.01, 0.012);
    pb.sphere(look.skin, s * 0.112, 0.18, 0.005, 0.026, 0.5, 1.1, 0.9, 8);
  }
  pb.box(0x8d4b41, 0, 0.115, -0.102, 0.042, 0.009, 0.01);
}

function buildHair(pb: PartBuilder, look: HumanLook): void {
  pb.sphere(look.hair, 0, 0.222, 0.018, 0.127, 0.95, 0.95, 1.02, 24);
  for (let i = 0; i < 5; i++) pb.capsule(look.hair, (i - 2) * 0.042, 0.318 - Math.abs(i - 2) * 0.009, 0.012, 0.018, 0.1, { rx: Math.PI / 2 + 0.12 });
  pb.box(look.hair, 0.02, 0.29, -0.07, 0.15, 0.05, 0.08, { rx: 0.35, rz: -0.12 });
  if (look.longHair) {
    pb.capsule(look.hair, 0, 0.1, 0.09, 0.075, 0.16);
    pb.sphere(look.hair, 0, 0.0, 0.1, 0.085, 1.1, 1, 0.7);
  }
}

function buildShirt(torso: PartBuilder, look: HumanLook): void {
  torso.capsule(look.pants, 0, 0.0, 0, 0.115, 0.12, { rz: Math.PI / 2 });
  torso.box(0x2a2019, 0, 0.075, 0, 0.32, 0.045, 0.215);
  torso.box(0xb9b2a0, 0, 0.075, -0.109, 0.042, 0.034, 0.006);
  for (const s of [-1, 1]) for (const z of [-1, 1]) torso.box(look.pants, s * 0.1, 0.075, z * 0.108, 0.014, 0.056, 0.008);
  torso.cyl(look.top, 0, 0.29, 0, 0.19, 0.158, 0.42, 26);
  // Ribbed hem and shoulder yoke seam
  torso.cyl(look.top, 0, 0.098, 0, 0.166, 0.163, 0.03, 26);
  torso.cyl(look.top, 0, 0.425, 0, 0.1885, 0.1885, 0.006, 26);
  torso.capsule(look.top, 0, SHOULDER_Y - 0.03, 0, 0.088, 0.27, { rz: Math.PI / 2 });
  torso.box(look.under, 0, 0.34, -0.155, 0.12, 0.38, 0.06, { rx: -0.076 });
  torso.cyl(look.under, 0, 0.56, 0, 0.07, 0.09, 0.07, 20);
}

/** Half width of a fitted bodice by height above the hips; the depth is `BODICE_DEPTH` of it. */
const BODICE: ReadonlyArray<readonly [y: number, r: number]> = [[0.02, 0.16], [0.08, 0.142], [0.16, 0.128], [0.24, 0.138], [0.34, 0.158], [0.42, 0.16], [0.48, 0.142], [0.53, 0.1], [0.565, 0.062]];
const BODICE_DEPTH = 0.78;
function bodiceRadius(y: number): number {
  for (let i = 1; i < BODICE.length; i++) {
    const [y0, r0] = BODICE[i - 1];
    const [y1, r1] = BODICE[i];
    if (y <= y1) return r0 + ((r1 - r0) * Math.max(0, y - y0)) / (y1 - y0);
  }
  return BODICE[BODICE.length - 1][1];
}
/** Point on the front of the bodice, `x` off centre and `lift` proud of the cloth. */
const onBodice = (x: number, y: number, lift = 0): number => {
  const r = bodiceRadius(y);
  return -Math.sqrt(Math.max(0, 1 - (x / r) ** 2)) * r * BODICE_DEPTH - lift;
};
/** Ring hugging the bodice: sash, collar or hem. */
function hoop(pb: PartBuilder, color: number, y: number, h: number, lift = 0.004): void {
  const geo = new THREE.CylinderGeometry(bodiceRadius(y + h / 2) + lift, bodiceRadius(y - h / 2) + lift, h, 36);
  geo.scale(1, 1, (bodiceRadius(y) * BODICE_DEPTH + lift) / (bodiceRadius(y) + lift));
  pb.add(geo, color, 0, y, 0);
}

function buildBodice(pb: PartBuilder, look: HumanLook): void {
  const curve = new THREE.CatmullRomCurve3(BODICE.map(([y, r]) => new THREE.Vector3(r, y, 0)));
  const body = new THREE.LatheGeometry(curve.getPoints(28).map((p) => new THREE.Vector2(p.x, p.y)), 40);
  body.scale(1, 1, BODICE_DEPTH);
  body.computeVertexNormals();
  pb.add(body, look.top);
  pb.capsule(look.top, 0, 0.475, 0, 0.064, 0.27, { rz: Math.PI / 2 });
  pb.cyl(look.under, 0, 0.57, 0, 0.05, 0.068, 0.045, 24);
}

/** One smooth egg for the cast's heads: full brow, soft cheeks, small chin carried slightly forward. */
function castSkull(nx: number, ny: number, nz: number, out: THREE.Vector3): THREE.Vector3 {
  const t = Math.max(0, -ny);
  const taper = 1 - 0.3 * t * t - 0.12 * t ** 4;
  return out.set(nx * 0.109 * taper, 0.187 + ny * 0.13, nz * 0.118 * (1 - 0.16 * t * t) - 0.014 * t * t);
}
/** Depth of the face at (x, y), `lift` metres proud of the skin. */
function faceZ(x: number, y: number, lift = 0): number {
  const ny = THREE.MathUtils.clamp((y - 0.187) / 0.13, -1, 1);
  const edge = castSkull(1, ny, 1, new THREE.Vector3());
  const t = Math.max(0, -ny);
  const ring = Math.sqrt(Math.max(0, 1 - ny * ny));
  const nx = Math.min(ring, Math.abs(x) / edge.x);
  return -Math.sqrt(Math.max(0, ring * ring - nx * nx)) * (edge.z + 0.014 * t * t) - 0.014 * t * t - lift;
}

/** Softer face for the lounge; the features themselves come from `makeUp`. */
function buildCastHead(pb: PartBuilder, look: HumanLook): void {
  const { skin } = look;
  pb.cyl(skin, 0, 0.03, 0.008, 0.041, 0.047, 0.13, 24);
  const geo = new THREE.SphereGeometry(1, 48, 40);
  const pos = geo.getAttribute('position');
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    castSkull(pos.getX(i), pos.getY(i), pos.getZ(i), v);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  const blush = new THREE.Color(0xf26d80);
  pb.add(geo, skin).shade((at, c) => {
    if (at.z > -0.04) return;
    const d = Math.hypot((Math.abs(at.x) - 0.062) / 0.03, (at.y - 0.152) / 0.02);
    c.lerp(blush, 0.34 * Math.exp(-d * d));
  });
  for (const s of [-1, 1]) pb.sphere(skin, s * 0.106, 0.18, 0.008, 0.022, 0.5, 1.1, 0.8, 14);
  pb.sphere(skin, 0, 0.158, faceZ(0, 0.158, -0.003), 0.0105, 0.8, 0.8, 1, 16);
}

function buildHumanGeometry(look: HumanLook): HumanGeometry {
  const torso = new PartBuilder();
  if (look.gown) buildBodice(torso, look);
  else buildShirt(torso, look);
  look.dressTorso?.(torso);

  const head = new PartBuilder();
  if (look.gown) buildCastHead(head, look);
  else buildHead(head, look);
  if (look.dressHair) look.dressHair(head);
  else buildHair(head, look);
  look.dressHead?.(head);

  const upper = new PartBuilder();
  upper.capsule(look.sleeve, 0, -0.12, 0, 0.062, 0.2);
  if (look.shortSleeve) upper.cyl(look.sleeve, 0, -0.222, 0, 0.0655, 0.0655, 0.022, 16);

  const fore = new PartBuilder();
  fore.capsule(look.shortSleeve ? look.skin : look.sleeve, 0, -0.1, 0, look.shortSleeve ? 0.044 : 0.053, 0.17);
  if (!look.shortSleeve) fore.cyl(look.sleeve, 0, -0.198, 0, 0.0565, 0.0565, 0.026, 16);
  fore.sphere(look.skin, 0, -0.242, 0, 0.046, 0.72, 1.05, 1, 14);
  for (let i = 0; i < 4; i++) fore.capsule(look.skin, 0, -0.284 + Math.abs(i - 1.5) * 0.005, (i - 1.5) * 0.0205, 0.0105, 0.034);
  fore.capsule(look.skin, 0, -0.252, -0.049, 0.0115, 0.03, { rx: 0.5 });

  const thigh = new PartBuilder();
  thigh.capsule(look.pants, 0, -0.2, 0, 0.083, 0.27);

  const shin = new PartBuilder();
  shin.capsule(look.shorts ? look.skin : look.pants, 0, -0.18, 0, look.shorts ? 0.055 : 0.066, 0.27);
  if (!look.shorts) shin.cyl(look.pants, 0, -0.352, 0, 0.07, 0.072, 0.03, 16);
  // Shoe: padded collar, vamp, rounded toe, laces and a moulded sole
  shin.box(look.shoes, 0, -0.418, 0.012, 0.1, 0.084, 0.13);
  shin.box(look.shoes, 0, -0.426, -0.085, 0.1, 0.062, 0.13, { rx: 0.16 });
  shin.sphere(look.shoes, 0, -0.436, -0.14, 0.05, 1, 0.68, 0.85, 16);
  for (let i = 0; i < 3; i++) shin.box(0xf4efe4, 0, -0.391 - i * 0.0055, -0.062 - i * 0.022, 0.056, 0.006, 0.008, { rx: 0.16 });
  shin.box(0xf4efe4, 0, -0.465, -0.025, 0.112, 0.03, 0.225);
  shin.cyl(0xf4efe4, 0, -0.465, -0.137, 0.056, 0.056, 0.03, 20);
  shin.box(0x2a2a2c, 0, -0.4785, -0.045, 0.108, 0.006, 0.24);

  const out = { torso: torso.build(), head: head.build(), upperArm: upper.build(), foreArm: fore.build(), thigh: thigh.build(), shin: shin.build() };
  if (look.build) {
    const { trunk, depth, arm, leg } = look.build;
    out.torso.scale(trunk, 1, depth);
    out.upperArm.scale(arm, 1, arm);
    out.foreArm.scale(1 + (arm - 1) * 0.6, 1, 1 + (arm - 1) * 0.6);
    for (const g of [out.thigh, out.shin]) g.scale(leg, 1, leg);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* The protagonist                                                     */
/* ------------------------------------------------------------------ */

/** One material's share of a body part. */
interface Layer {
  geo: THREE.BufferGeometry;
  mat: THREE.Material;
  /** Thin shells and trinkets stay out of the shadow pass. */
  cast?: boolean;
}

/** Everything a rig hangs on its joints. Sides may differ: a watch here, a tattoo there. */
interface RigParts {
  torso: Layer[];
  head: Layer[];
  upperArm: [left: Layer[], right: Layer[]];
  foreArm: [left: Layer[], right: Layer[]];
  thigh: [left: Layer[], right: Layer[]];
  shin: [left: Layer[], right: Layer[]];
  /** Distance of each shoulder joint from the spine. */
  shoulder: number;
  /** Height of the head joint over the hips. */
  neck: number;
}

interface HeroParts extends RigParts {
  /** Cropped hair and stubble, worn bare-headed. */
  hair: Layer[];
  /** Balaclava, worn on a job. */
  mask: Layer[];
}

/** Same garment for every joint, mirrored limbs. */
const SHOULDER = 0.238;
function plainParts(g: HumanGeometry, mat: THREE.Material, build?: Physique): RigParts {
  const one = (geo: THREE.BufferGeometry): Layer[] => [{ geo, mat }];
  const two = (geo: THREE.BufferGeometry): [Layer[], Layer[]] => [one(geo), one(geo)];
  return { torso: one(g.torso), head: one(g.head), upperArm: two(g.upperArm), foreArm: two(g.foreArm), thigh: two(g.thigh), shin: two(g.shin), shoulder: SHOULDER * (build?.trunk ?? 1), neck: 0.57 };
}

type Curve = ReadonlyArray<readonly [number, number]>;
interface LimbShape {
  y0: number;
  y1: number;
  rx: Curve;
  rz: Curve;
  /** Extra radius at an angle (0 in front, positive towards his left) and height. */
  swell?: (a: number, y: number) => number;
  /** Rounds the top off into a dome this tall. */
  dome?: number;
}

/** Limb hanging along -Y. Wraps its texture like the trunk does: front at u = 0.5. */
function limb(s: LimbShape, cols: number, rows: number, uvScale: [number, number] = [1, 1]): THREE.BufferGeometry {
  return surfaceGeometry(cols, rows, (u, v, out) => {
    const a = (u - 0.5) * Math.PI * 2;
    let y = s.y0 + (s.y1 - s.y0) * v;
    let round = 1;
    if (s.dome && v > 0.7) {
      const t = ((v - 0.7) / 0.3) * (Math.PI / 2);
      const base = s.y1 - s.dome;
      y = base + Math.sin(t) * s.dome;
      round = Math.cos(t);
    } else if (s.dome) y = s.y0 + (s.y1 - s.dome - s.y0) * (v / 0.7);
    const k = s.swell?.(a, y) ?? 0;
    out.set(-Math.sin(a) * (profile(s.rx, y) + k) * round, y, -Math.cos(a) * (profile(s.rz, y) + k) * round);
  }, true, uvScale);
}

const bell = (v: number, mid: number, width: number): number => Math.exp(-0.5 * ((v - mid) / width) ** 2);
/** Distance between two angles. */
const apart = (a: number, b: number): number => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/** Deltoid, biceps and triceps. `side` is -1 for his left. */
function heroUpperArm(side: number): THREE.BufferGeometry {
  const outer = -side * (Math.PI / 2);
  const arm = limb({
    y0: -0.285, y1: 0.042, dome: 0.078,
    rx: [[-0.285, 0.038], [-0.24, 0.042], [-0.18, 0.048], [-0.12, 0.053], [-0.06, 0.06], [-0.01, 0.062], [0.05, 0.062]],
    rz: [[-0.285, 0.041], [-0.24, 0.0445], [-0.18, 0.051], [-0.12, 0.057], [-0.06, 0.065], [-0.01, 0.069], [0.05, 0.069]],
    swell: (a, y) =>
      0.0165 * bell(apart(a, 0), 0, 0.6) * bell(y, -0.152, 0.04) + 0.0135 * bell(apart(a, Math.PI), 0, 0.62) * bell(y, -0.112, 0.046)
      + 0.0115 * bell(apart(a, outer), 0, 0.85) * bell(y, -0.035, 0.045) - 0.0085 * bell(apart(a, outer), 0, 0.5) * bell(y, -0.118, 0.018)
      - 0.005 * bell(apart(a, outer), 0, 0.24) * bell(y, -0.17, 0.045)
  }, 40, 36);
  // The cap leans in under the trapezius instead of standing up beside it
  const pos = arm.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const k = clamp01((pos.getY(i) + 0.05) / 0.092);
    pos.setX(i, pos.getX(i) - side * 0.036 * k * k * (3 - 2 * k));
  }
  arm.computeVertexNormals();
  return arm;
}

const FOREARM: LimbShape = {
  y0: -0.215, y1: 0.034,
  rx: [[-0.215, 0.0255], [-0.19, 0.0265], [-0.15, 0.033], [-0.1, 0.0415], [-0.05, 0.0465], [-0.01, 0.0435], [0.034, 0.038]],
  rz: [[-0.215, 0.032], [-0.19, 0.0325], [-0.15, 0.0375], [-0.1, 0.045], [-0.05, 0.05], [-0.01, 0.0455], [0.034, 0.039]],
  swell: (a, y) => 0.0055 * bell(apart(a, 0.5), 0, 0.5) * bell(y, -0.045, 0.035) + 0.0035 * bell(apart(a, -2.2), 0, 0.5) * bell(y, -0.075, 0.04)
    + 0.0012 * Math.cos(a * 7) * bell(y, -0.19, 0.022)
};

/** Open, relaxed hand. `side` is -1 for his left; the thumb points forward. */
function heroHand(pb: PartBuilder, side: number): void {
  const palm = limb({
    y0: -0.287, y1: -0.2,
    rx: [[-0.287, 0.0105], [-0.27, 0.0145], [-0.24, 0.0165], [-0.2, 0.0235]],
    rz: [[-0.287, 0.0375], [-0.27, 0.042], [-0.24, 0.041], [-0.2, 0.031]],
    swell: (a, y) => 0.0035 * bell(apart(a, 0), 0, 0.5) * bell(y, -0.235, 0.018)
  }, 20, 10);
  pb.add(palm, 0xffffff, 0, 0, 0);
  const inward = -side;
  for (let i = 0; i < 4; i++) {
    const z = (i - 1.5) * 0.0198;
    const reach = [0.95, 1.06, 1, 0.82][i];
    const r = 0.0094 - (i === 3 ? 0.0012 : 0);
    pb.sphere(0xffffff, side * 0.002, -0.281, z, r * 1.12, 1, 1, 1, 12);
    pb.capsule(0xffffff, inward * 0.004, -0.298, z, r, 0.022 * reach, { rz: inward * 0.3 });
    pb.capsule(0xffffff, inward * 0.0135, -0.3215, z, r * 0.9, 0.0165 * reach, { rz: inward * 0.72 });
    pb.capsule(0xffffff, inward * 0.0255, -0.334, z, r * 0.82, 0.01 * reach, { rz: inward * 1.25 });
  }
  pb.capsule(0xffffff, inward * 0.004, -0.242, -0.0405, 0.0125, 0.03, { rx: 0.55 });
  pb.capsule(0xffffff, inward * 0.008, -0.2695, -0.055, 0.0102, 0.022, { rx: 0.28, rz: inward * 0.2 });
}

/** Black field watch: rubber strap, steel bezel, lit dial. Worn on the back of the wrist. */
function heroWatch(pb: PartBuilder, y: number, side: number): void {
  const strap = new THREE.CylinderGeometry(1, 1, 0.021, 30, 1, true);
  strap.scale(0.0305, 1, 0.037);
  pb.add(strap, 0x14161a, 0, y, 0);
  for (const e of [-1, 1]) {
    const edge = new THREE.TorusGeometry(1, 0.045, 6, 30);
    edge.scale(0.0303, 0.0368, 0.04).rotateX(Math.PI / 2);
    pb.add(edge, 0x1d2026, 0, y + e * 0.0105, 0);
  }
  const face = side * 0.0355;
  const disc = (color: number, x: number, r: number, t: number, seg = 28): void => {
    pb.cyl(color, x, y, 0, r, r, t, seg, { rz: Math.PI / 2 });
  };
  disc(0x1a1d22, side * 0.032, 0.0222, 0.012);
  disc(0x59616b, face + side * 0.0035, 0.0212, 0.004);
  disc(0x0a0d12, face + side * 0.0056, 0.0174, 0.0016);
  for (let i = 0; i < 12; i++) {
    const t = (i / 12) * Math.PI * 2;
    pb.box(i % 3 ? 0xc9d6d2 : 0x9dffce, face + side * 0.0067, y + Math.cos(t) * 0.0145, Math.sin(t) * 0.0145, 0.0006, i % 3 ? 0.0022 : 0.0036, 0.0013, { rx: t });
  }
  pb.box(0xeef6f2, face + side * 0.0069, y + 0.0032, 0.0028, 0.0006, 0.0098, 0.0014, { rx: 0.72 });
  pb.box(0xeef6f2, face + side * 0.0069, y + 0.0054, -0.0034, 0.0006, 0.0134, 0.0011, { rx: -0.56 });
  pb.box(0xff5a3c, face + side * 0.0071, y - 0.0042, 0.001, 0.0005, 0.0126, 0.0006, { rx: 0.2 });
  for (const z of [-1, 1]) pb.box(0x23262c, side * 0.0335, y, z * 0.0235, 0.009, 0.012, 0.005);
  pb.cyl(0x59616b, side * 0.034, y, -0.0262, 0.0028, 0.0028, 0.005, 10, { rx: Math.PI / 2 });
}

/** Trouser leg from hip to knee. */
function heroThigh(): THREE.BufferGeometry {
  return limb({
    y0: -0.445, y1: 0.07,
    rx: [[-0.445, 0.066], [-0.36, 0.0705], [-0.24, 0.08], [-0.12, 0.09], [-0.02, 0.097], [0.03, 0.09], [0.07, 0.07]],
    rz: [[-0.445, 0.07], [-0.36, 0.0765], [-0.24, 0.0865], [-0.12, 0.096], [0, 0.101], [0.07, 0.09]],
    swell: (a, y) => 0.0026 * Math.sin(y * 62 + a * 2) * Math.sin(a * 2 + 0.6) + 0.0032 * Math.sin(y * 110 + Math.cos(a) * 3) * bell(y, -0.4, 0.05)
      + 0.0028 * Math.sin(y * 90 - a * 3) * bell(y, 0.02, 0.04)
  }, 40, 44, [2, 2]);
}

/** Lower leg, bloused over the boot. */
function heroShin(): THREE.BufferGeometry {
  return limb({
    y0: -0.392, y1: 0.05,
    rx: [[-0.392, 0.05], [-0.366, 0.068], [-0.33, 0.073], [-0.26, 0.068], [-0.16, 0.07], [-0.06, 0.07], [0.05, 0.062]],
    rz: [[-0.392, 0.054], [-0.366, 0.073], [-0.33, 0.077], [-0.26, 0.072], [-0.16, 0.077], [-0.06, 0.074], [0.05, 0.065]],
    swell: (a, y) => 0.0052 * Math.sin(y * 150 + Math.cos(a) * 2.4 + a) * bell(y, -0.33, 0.055) + 0.0026 * Math.sin(y * 60 + a * 2) * Math.sin(a * 2)
      + 0.003 * bell(apart(a, Math.PI), 0, 0.7) * bell(y, -0.13, 0.06)
  }, 36, 40, [2, 1.8]);
}

/** Bellows pocket with flap on the outer thigh. */
function heroPocket(side: number): THREE.BufferGeometry[] {
  const at = (geo: THREE.BufferGeometry, x: number, y: number, z: number, rz = 0): THREE.BufferGeometry => geo.rotateZ(rz).translate(side * x, y, z);
  return [
    at(new RoundedBoxGeometry(0.03, 0.15, 0.13, 3, 0.011), 0.077, -0.235, 0.004, side * 0.05),
    at(new RoundedBoxGeometry(0.012, 0.052, 0.139, 3, 0.005), 0.0965, -0.179, 0.004, side * 0.1)
  ];
}

const THREAD = 0xa79a72;
/** Ankle boots: padded collar, speed laces, welted toe and a deep lugged sole. */
function heroBoot(pb: PartBuilder): void {
  const leather = 0x2c2723;
  const worn = 0x3a332d;
  const rubber = 0x121110;
  pb.cyl(leather, 0, -0.366, 0.01, 0.061, 0.058, 0.07, 24);
  pb.add(new THREE.TorusGeometry(0.058, 0.0085, 8, 26).scale(1, 1, 1.3), worn, 0, -0.335, 0.01, { rx: Math.PI / 2 });
  pb.sphere(leather, 0, -0.424, 0.032, 0.056, 0.96, 1.05, 1.02, 22);
  pb.capsule(leather, 0, -0.421, -0.05, 0.049, 0.085, { rx: Math.PI / 2 - 0.15 });
  pb.sphere(worn, 0, -0.433, -0.122, 0.0525, 1.02, 0.74, 1.04, 24);
  // Tongue, eyelet stays and crossed laces
  pb.box(worn, 0, -0.373, -0.048, 0.046, 0.085, 0.015, { rx: 0.42 });
  for (const s of [-1, 1]) {
    pb.box(worn, s * 0.032, -0.383, -0.05, 0.015, 0.09, 0.012, { rx: 0.5, rz: s * 0.12 });
    for (let i = 0; i < 5; i++) pb.cyl(0x8f8a7c, s * 0.0325, -0.353 - i * 0.0135, -0.0475 - i * 0.0092, 0.0032, 0.0032, 0.006, 8, { rx: Math.PI / 2 - 0.5 });
  }
  for (let i = 0; i < 5; i++) for (const s of [-1, 1]) pb.box(0x17161a, 0, -0.354 - i * 0.0135, -0.0525 - i * 0.0094, 0.062, 0.0042, 0.0042, { rz: s * 0.2, rx: 0.5 });
  pb.box(0x17161a, 0.018, -0.347, -0.061, 0.03, 0.0035, 0.004, { rz: -0.7 });
  pb.box(0x17161a, -0.018, -0.347, -0.061, 0.03, 0.0035, 0.004, { rz: 0.7 });
  // Stitched welt, midsole, then lugs
  pb.box(0x4a3f33, 0, -0.4545, -0.03, 0.112, 0.008, 0.19);
  pb.cyl(0x4a3f33, 0, -0.4545, -0.124, 0.058, 0.058, 0.008, 26);
  pb.box(rubber, 0, -0.465, 0.046, 0.108, 0.018, 0.09);
  pb.box(rubber, 0, -0.464, -0.045, 0.11, 0.014, 0.17);
  pb.cyl(rubber, 0, -0.464, -0.126, 0.0575, 0.0575, 0.014, 26);
  for (let i = 0; i < 9; i++) {
    const z = 0.08 - i * 0.029;
    if (i === 3) continue;
    const wide = i > 7 ? 0.034 : 0.05;
    for (const s of [-1, 1]) pb.box(rubber, s * 0.0325, -0.4755, z, wide, 0.012, 0.017, { ry: s * 0.24 });
  }
}

/** Gold-rimmed aviators hooked by one temple into the neckline. */
function heroAviators(frame: PartBuilder, lens: PartBuilder): void {
  const gold = 0xd9b765;
  const outline = (t: number, k: number): [number, number] => {
    // Teardrop: flat on top, full below and outwards
    const c = Math.cos(t);
    const s = Math.sin(t);
    return [c * 0.0265 * k * (1 + 0.1 * s), (s > 0 ? s * 0.0165 : s * 0.0245) * k + 0.0035 * c * (s < 0 ? -1 : 0)];
  };
  const centre = new THREE.Vector3();
  trunkSurface(0.5, trunkUv(0, 0.438).v, centre, 0.011);
  for (const s of [-1, 1]) {
    const shape = new THREE.Shape();
    const rim: THREE.Vector3[] = [];
    for (let i = 0; i < 36; i++) {
      const [x, y] = outline((i / 36) * Math.PI * 2, 1);
      if (i) shape.lineTo(x * s, y);
      else shape.moveTo(x * s, y);
      rim.push(new THREE.Vector3(x * s, y, 0));
    }
    const o = { rx: -0.12, ry: -s * 0.16 };
    // The lens faces away from the chest
    const glass = new THREE.ShapeGeometry(shape, 4);
    const pos = glass.getAttribute('position');
    for (let i = 0; i < pos.count; i++) glass.getAttribute('uv').setXY(i, 0.5 + pos.getX(i) / 0.06, 0.58 + pos.getY(i) / 0.045);
    lens.add(glass.rotateY(Math.PI), 0xffffff, s * 0.0305, centre.y - 0.012, centre.z - 0.0085, { rx: o.rx, ry: s * 0.16 });
    frame.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rim, true), 44, 0.0013, 6, true), gold, s * 0.0305, centre.y - 0.012, centre.z - 0.0082, { rx: o.rx, ry: -s * 0.16 });
    frame.cyl(0xe8e0d0, s * 0.0085, centre.y - 0.017, centre.z - 0.0035, 0.0028, 0.0028, 0.002, 8, { rx: Math.PI / 2 });
    // Folded temples lie behind the lenses
    frame.box(gold, s * 0.004, centre.y - 0.003 - (s > 0 ? 0.004 : 0), centre.z - 0.002, 0.1, 0.0016, 0.0016, { rz: s * 0.04 });
  }
  frame.box(gold, 0, centre.y + 0.0015, centre.z - 0.0088, 0.016, 0.0016, 0.0016);
  frame.box(gold, 0, centre.y - 0.0075, centre.z - 0.0094, 0.012, 0.0014, 0.0014);
  // The arm that holds them: over the binding and down inside
  frame.box(0x2a2320, 0, centre.y + 0.006, centre.z - 0.003, 0.0032, 0.042, 0.0026, { rx: -0.1 });
}

/** Curb chain lying on the collarbones. */
function heroChain(pb: PartBuilder): void {
  const loop: THREE.Vector3[] = [];
  for (let i = 0; i < 90; i++) {
    const a = (i / 90 - 0.5) * 2;
    const k = 1 - (1 - Math.abs(a)) ** 1.25;
    const u = 0.5 + Math.sign(a) * 0.5 * k;
    loop.push(trunkSurface(u, trunkUv(0, 0.47 + 0.112 * (1 - (1 - Math.abs(a)) ** 2.3)).v, new THREE.Vector3(), 0.0078));
  }
  const curve = new THREE.CatmullRomCurve3(loop, true);
  const links = Math.round(curve.getLength() / 0.0076);
  const points = curve.getSpacedPoints(links);
  for (let i = 0; i < links; i++) {
    const p = points[i];
    const q = points[i + 1];
    const link = new THREE.TorusGeometry(0.0034, 0.00105, 5, 10);
    link.scale(1.3, 0.8, 1);
    const dir = q.clone().sub(p);
    link.rotateX(i % 2 ? 0.75 : -0.75);
    link.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir.normalize()));
    pb.add(link, 0xdfe3e8, p.x, p.y, p.z);
  }
}

/** Assembles every layer of the player character. Geometry belongs to the kit, materials to the library. */
function buildHero(kit: EntityKit): HeroParts {
  const { lib } = kit;
  const skin = lib.heroSkin();
  const tattoo = lib.heroTattoo();
  const cargo = lib.heroCargo();
  const gear = lib.painted(0.62, 0);
  const metal = lib.chrome(0.2);
  const own = (key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry => kit.geo(`hero:${key}`, make);
  const parts = (key: string, fn: (pb: PartBuilder) => void): THREE.BufferGeometry => own(key, () => {
    const pb = new PartBuilder();
    fn(pb);
    return pb.build();
  });

  /* trunk */
  const lens = new PartBuilder();
  const frame = new PartBuilder();
  heroAviators(frame, lens);
  const torso: Layer[] = [
    { geo: own('trunk', () => surfaceGeometry(88, 84, (u, v, o) => trunkSurface(u, v, o), true, [3, 3])), mat: skin },
    { geo: own('tank', () => surfaceGeometry(96, 72, (u, v, o) => trunkSurface(u, v, o, 0.0045, true), true)), mat: lib.heroTank() },
    { geo: own('hips', () => limb({
      y0: -0.085, y1: 0.088,
      rx: [[-0.085, 0.05], [-0.06, 0.105], [-0.025, 0.155], [0.03, 0.161], [0.088, 0.1555]],
      rz: [[-0.085, 0.035], [-0.06, 0.07], [-0.025, 0.104], [0.03, 0.116], [0.088, 0.115]],
      swell: (a, y) => 0.0024 * Math.sin(a * 6 + y * 60) * bell(y, -0.02, 0.03)
    }, 48, 16, [4, 1])), mat: cargo },
    { geo: parts('belt', (pb) => {
      const band = (color: number, y: number, h: number, grow: number): void => {
        const g = new THREE.CylinderGeometry(1, 1, h, 48, 1, true);
        g.scale(0.158 + grow, 1, 0.1175 + grow);
        pb.add(g, color, 0, y, 0);
      };
      band(0x17181b, 0.064, 0.04, 0.002);
      band(0x26282d, 0.064, 0.029, 0.0032);
      const edge = new THREE.TorusGeometry(1, 0.016, 5, 48);
      for (const y of [0.0445, 0.0835]) pb.add(edge.clone().scale(0.1595, 0.119, 0.11).rotateX(Math.PI / 2), 0x0f1012, 0, y, 0);
      edge.dispose();
      for (const a of [0.75, 1.55, 2.5, -0.75, -1.55, -2.5]) pb.box(0x6d6444, -Math.sin(a) * 0.1615, 0.064, -Math.cos(a) * 0.121, 0.013, 0.052, 0.006, { ry: a });
      // Fly and hand-pocket seams
      pb.box(0x6d6444, 0.012, 0.005, -0.1185, 0.0022, 0.075, 0.002);
      for (const s of [-1, 1]) pb.box(THREAD, s * 0.115, 0.006, -0.0905, 0.0016, 0.07, 0.0016, { rz: -s * 0.5, ry: -s * 0.75 });
    }), mat: gear },
    { geo: parts('buckle', (pb) => {
      const z = -0.1235;
      const ring = new RoundedBoxGeometry(0.056, 0.043, 0.007, 3, 0.003);
      pb.add(ring, 0xa9afb6, 0, 0.064, z);
      pb.box(0x6b7178, 0, 0.064, z - 0.0036, 0.042, 0.028, 0.0015);
      pb.cyl(0xcfd4d9, 0.009, 0.064, z - 0.0052, 0.0026, 0.0026, 0.03, 10, { rz: Math.PI / 2 });
      for (const s of [-1, 1]) pb.cyl(0xcfd4d9, s * 0.0235, 0.064 + s * 0.016, z - 0.0038, 0.0019, 0.0019, 0.002, 8, { rx: Math.PI / 2 });
    }), mat: lib.painted(0.36, 0.85) },
    { geo: parts('chain', heroChain), mat: metal, cast: false },
    { geo: own('aviator-frame', () => frame.build()), mat: metal, cast: false },
    { geo: own('aviator-lens', () => lens.build()), mat: lib.aviatorLens(), cast: false }
  ];

  /* head */
  const face = lib.heroFace();
  const shell = (key: string, offset: number, cols: number, rows: number): THREE.BufferGeometry => own(key, () => surfaceGeometry(cols, rows, (u, v, o) => headSurface(u, v, o, offset), true));
  const head: Layer[] = [
    { geo: own('head', () => surfaceGeometry(132, 124, (u, v, o) => headSurface(u, v, o), true)), mat: face },
    { geo: own('lids', buildHeroLids), mat: face },
    { geo: own('eyes', buildHeroEyes), mat: lib.heroEye(), cast: false },
    { geo: parts('lashes', (pb) => {
      for (const s of [-1, 1]) for (const [tilt, r, tube] of [[-0.3, 0.01405, 0.0009], [0.27, 0.0139, 0.0004]] as const) {
        const lash = new THREE.TorusGeometry(r, tube, 5, 22, Math.PI * 0.82);
        lash.rotateZ(Math.PI * 0.09).rotateX(-Math.PI / 2 - tilt);
        pb.add(lash, 0x1d130e, s * HEAD.eye.x, HEAD.cy, HEAD.eye.z);
      }
    }), mat: gear, cast: false }
  ];
  const ears: Layer = { geo: parts('ears', (pb) => {
    for (const s of [-1, 1]) {
      const at = (g: THREE.BufferGeometry, color: number, x: number, y: number, z: number): void => {
        g.rotateY(s * 0.34).rotateX(0.16);
        pb.add(g, color, s * x, HEAD.cy + y, z);
      };
      const blob = (x: number, y: number, z: number): THREE.BufferGeometry => new THREE.SphereGeometry(1, 20, 14).scale(x, y, z);
      const rim = (r: number, tube: number, arc: number, turn: number): THREE.BufferGeometry => new THREE.TorusGeometry(r, tube, 8, 28, arc).rotateZ(turn).rotateY(-Math.PI / 2).scale(1, 1.3, 0.8);
      at(blob(0.0062, 0.0295, 0.0178), 0xefd8ce, 0.0815, -0.008, 0.016);
      at(rim(0.0212, 0.0034, Math.PI * 1.5, -Math.PI * 0.5), 0xffffff, 0.084, -0.0065, 0.0165);
      at(rim(0.0118, 0.0027, Math.PI * 1.25, -Math.PI * 0.42), 0xf6e6de, 0.0866, -0.0065, 0.0155);
      at(blob(0.0024, 0.0098, 0.0058), 0x8a6658, 0.0868, -0.0095, 0.0112);
      at(blob(0.0056, 0.0078, 0.0078), 0xffffff, 0.0832, -0.033, 0.0115);
      at(blob(0.0036, 0.0058, 0.0036), 0xfbeee8, 0.0845, -0.0115, 0.0028);
    }
  }), mat: lib.heroTintedSkin() };

  const hair: Layer[] = [0, 1, 2, 3, 4].map((i) => ({ geo: shell(`crop:${i}`, 0.0011 + i * 0.00105, 84, 64), mat: lib.heroStubble(i), cast: false }));
  hair.push(ears);

  const mask: Layer[] = [
    { geo: own('balaclava', () => surfaceGeometry(112, 100, (u, v, o) => headSurface(u, v, o, 0.0062, 0.2), true)), mat: lib.heroBalaclava() },
    { geo: parts('balaclava-trim', (pb) => {
      const rim: THREE.Vector3[] = [];
      for (let i = 0; i < 64; i++) {
        const { u, v } = eyeSlotRim(i / 64);
        rim.push(headSurface(u, v, new THREE.Vector3(), 0.0066, 0.2));
      }
      pb.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rim, true), 128, 0.0017, 7, true), 0x24262b, 0, 0, 0);
      // Ribbed collar tucked round the neck, with a rolled hem
      const collar = limb({
        y0: -0.004, y1: 0.09,
        rx: [[-0.004, 0.0865], [0.018, 0.0795], [0.05, 0.0755], [0.09, 0.072]],
        rz: [[-0.004, 0.083], [0.018, 0.08], [0.05, 0.078], [0.09, 0.075]],
        swell: (a, y) => 0.0013 * Math.sin(a * 44) + 0.002 * Math.sin(y * 120 + Math.cos(a) * 2)
      }, 132, 18);
      pb.add(collar, 0x131417, 0, 0, 0.012);
      pb.add(new THREE.TorusGeometry(0.0865, 0.0036, 7, 44).scale(1, 0.96, 1), 0x1c1d21, 0, -0.003, 0.012, { rx: Math.PI / 2 });
    }), mat: lib.cloth() }
  ];

  /* limbs */
  const upper = (side: number): Layer[] => [{ geo: own(`upper:${side}`, () => heroUpperArm(side)), mat: side < 0 ? tattoo : skin }];
  const fore = (side: number): Layer[] => {
    const layers: Layer[] = [
      { geo: own('fore', () => limb(FOREARM, 32, 30)), mat: skin },
      { geo: parts(`hand:${side}`, (pb) => heroHand(pb, side)), mat: skin }
    ];
    if (side < 0) layers.push({ geo: parts('watch', (pb) => heroWatch(pb, -0.184, side)), mat: lib.painted(0.34, 0.35) });
    return layers;
  };
  const thigh = (side: number): Layer[] => [
    { geo: own('thigh', heroThigh), mat: cargo },
    { geo: own(`pocket:${side}`, () => {
      const pieces = heroPocket(side);
      const merged = mergeGeometries(pieces, false);
      pieces.forEach((g) => g.dispose());
      return merged;
    }), mat: cargo },
    { geo: parts(`pocket-trim:${side}`, (pb) => {
      // Twin-needle stitching, snaps, and the outseam
      const x = side * 0.104;
      for (const y of [-0.1965, -0.2015]) pb.box(THREAD, x - side * 0.0005, y, 0.004, 0.0012, 0.0011, 0.126, { rz: side * 0.1 });
      for (const z of [-0.048, 0.056]) {
        pb.box(THREAD, side * 0.0935, -0.252, z, 0.0012, 0.1, 0.0011, { rz: side * 0.05 });
        pb.cyl(0x2b2a24, x, -0.187, z * 0.72, 0.0052, 0.0052, 0.003, 12, { rz: Math.PI / 2 });
      }
      pb.box(0x6d6444, side * 0.0885, -0.05, 0.004, 0.002, 0.2, 0.003);
    }), mat: gear, cast: false }
  ];
  const shin: Layer[] = [{ geo: own('shin', heroShin), mat: cargo }, { geo: parts('boot', heroBoot), mat: lib.painted(0.55, 0) }];
  return {
    torso, head, hair, mask,
    upperArm: [upper(-1), upper(1)], foreArm: [fore(-1), fore(1)], thigh: [thigh(-1), thigh(1)], shin: [shin, shin], shoulder: 0.2, neck: 0.55
  };
}

/** Eyelids: two half-shells whose edges cross at the corners, leaving an almond open between them. */
function buildHeroLids(): THREE.BufferGeometry {
  const pieces: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) for (const [upper, tilt, r] of [[true, -0.3, 0.01385], [false, 0.27, 0.01365]] as const) {
    const g = new THREE.SphereGeometry(r, 26, 12, 0, Math.PI * 2, 0, Math.PI / 2);
    if (!upper) g.rotateX(Math.PI);
    g.rotateX(-tilt);
    g.scale(1.1, 1, 1);
    g.translate(s * HEAD.eye.x, HEAD.cy, HEAD.eye.z);
    // Borrow the painted skin right behind each point
    const pos = g.getAttribute('position');
    const uv = g.getAttribute('uv');
    for (let i = 0; i < pos.count; i++) {
      const p = faceUv(pos.getX(i), pos.getY(i) - HEAD.cy + (upper ? 0.002 : -0.003));
      uv.setXY(i, p.u, p.v);
    }
    pieces.push(g);
  }
  const merged = mergeGeometries(pieces, false);
  pieces.forEach((g) => g.dispose());
  return merged;
}

function buildHeroEyes(): THREE.BufferGeometry {
  const pieces = [-1, 1].map((s) => {
    const g = new THREE.SphereGeometry(HEAD.eye.r, 28, 20);
    const pos = g.getAttribute('position');
    const uv = g.getAttribute('uv');
    for (let i = 0; i < pos.count; i++) uv.setXY(i, 0.5 - pos.getX(i) / HEAD.eye.r / 2, 0.5 + pos.getY(i) / HEAD.eye.r / 2);
    // Eyes converge a touch, the way a stare does
    return g.rotateY(s * 0.05).translate(s * HEAD.eye.x, HEAD.cy, HEAD.eye.z);
  });
  const merged = mergeGeometries(pieces, false);
  pieces.forEach((g) => g.dispose());
  return merged;
}

/** Hangs layers on a joint and returns their meshes. */
function dress(joint: THREE.Object3D, layers: readonly Layer[]): THREE.Mesh[] {
  return layers.map(({ geo, mat, cast = true }) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = cast;
    m.receiveShadow = true;
    joint.add(m);
    return m;
  });
}

/** Lift of the contact decals over the floor: clears the thickest carpet in the casino. */
const DECAL_Y = 0.034;

class HumanRig {
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  readonly hips = new THREE.Group();
  readonly head = new THREE.Group();
  readonly shoulderL = new THREE.Group();
  readonly shoulderR = new THREE.Group();
  readonly elbowL = new THREE.Group();
  readonly elbowR = new THREE.Group();
  readonly legL = new THREE.Group();
  readonly legR = new THREE.Group();
  readonly kneeL = new THREE.Group();
  readonly kneeR = new THREE.Group();
  readonly hand = new THREE.Group();
  private readonly meshes: THREE.Mesh[] = [];
  private casting = true;
  private phase = Math.random() * 6;
  private crouch = 0;
  private lastX = NaN;
  private lastZ = NaN;
  private groundY = 0;
  /** Soft shade under the feet. Stays on whatever the figure last stood on. */
  private readonly contact: THREE.Mesh;
  private support = 0;

  constructor(kit: EntityKit, parts: RigParts) {
    const hang = (joint: THREE.Object3D, layers: readonly Layer[]): void => {
      this.meshes.push(...dress(joint, layers).filter((m) => m.castShadow));
    };
    this.contact = kit.contact('blob', 1.1, 1.1, 0.82);
    this.root.add(this.body, this.contact);
    this.body.add(this.hips);
    this.hips.position.y = HIP_Y;
    hang(this.hips, parts.torso);
    this.hips.add(this.head, this.shoulderL, this.shoulderR);
    this.head.position.y = parts.neck;
    hang(this.head, parts.head);
    for (const [s, shoulder, elbow] of [[-1, this.shoulderL, this.elbowL], [1, this.shoulderR, this.elbowR]] as const) {
      shoulder.position.set(s * parts.shoulder, SHOULDER_Y - 0.02, 0);
      shoulder.rotation.order = 'YXZ';
      elbow.position.y = -UPPER_ARM;
      hang(shoulder, parts.upperArm[s < 0 ? 0 : 1]);
      shoulder.add(elbow);
      hang(elbow, parts.foreArm[s < 0 ? 0 : 1]);
    }
    this.elbowR.add(this.hand);
    this.hand.position.y = -0.25;
    this.hand.rotation.x = -Math.PI / 2;
    for (const [s, leg, knee] of [[-1, this.legL, this.kneeL], [1, this.legR, this.kneeR]] as const) {
      leg.position.set(s * 0.1, HIP_Y - 0.02, 0);
      knee.position.y = -THIGH;
      hang(leg, parts.thigh[s < 0 ? 0 : 1]);
      leg.add(knee);
      hang(knee, parts.shin[s < 0 ? 0 : 1]);
      this.body.add(leg);
    }
  }

  /** Distant rigs skip the shadow pass, where a dozen tiny limbs cost as much as a building. */
  castShadows(on: boolean): void {
    if (on === this.casting) return;
    this.casting = on;
    for (const m of this.meshes) m.castShadow = on;
  }

  /** Places the rig and animates locomotion. Arms are left for the caller to pose. */
  locomote(x: number, y: number, z: number, yaw: number, ratio: number, crouching: boolean, airborne: boolean, dt: number): number {
    const moved = Number.isNaN(this.lastX) ? 0 : Math.min(1, Math.hypot(x - this.lastX, z - this.lastZ));
    if (Number.isNaN(this.lastX)) this.groundY = groundAt(x, z);
    this.lastX = x;
    this.lastZ = z;
    this.groundY = damp(this.groundY, groundAt(x, z), 16, dt);
    this.root.position.set(x, y + this.groundY, z);
    this.root.rotation.y = yaw;
    if (!airborne) this.support = y;
    const height = Math.max(0, y - this.support);
    this.contact.position.set(0, DECAL_Y - height, 0);
    this.contact.scale.setScalar(Math.max(0.01, 0.95 * (1 - height / 1.8)));
    const r = clamp01(ratio);
    this.phase += moved * ((Math.PI * 2) / (1.25 + r * 1.35));
    this.crouch = damp(this.crouch, crouching ? 1 : 0, 12, dt);
    const c = this.crouch;
    const amp = moved > 0.0005 || r > 0.05 ? (0.32 + r * 0.6) * Math.min(1, r * 3 + 0.2) * (1 - c * 0.4) : 0;
    const drop = c * 0.33;
    this.hips.position.y = HIP_Y - drop + Math.abs(Math.sin(this.phase)) * 0.035 * Math.min(1, amp * 2);
    this.hips.rotation.x = -(c * 0.42 + r * 0.14);
    this.hips.rotation.y = Math.sin(this.phase) * amp * 0.12;
    this.head.rotation.x = c * 0.36 + r * 0.1;
    for (const [s, leg, knee] of [[1, this.legL, this.kneeL], [-1, this.legR, this.kneeR]] as const) {
      const swing = Math.sin(this.phase) * s;
      const lift = Math.max(0, Math.cos(this.phase) * s);
      leg.position.y = HIP_Y - 0.02 - drop;
      leg.rotation.x = airborne ? 0.5 + s * 0.35 : swing * amp + c * 1.1;
      knee.rotation.x = airborne ? -1.0 : -lift * amp * 1.35 - c * 1.75;
    }
    return Math.sin(this.phase) * amp;
  }

  /** Stretches the contact shade under a body lying behind (+1) or ahead (-1) of its feet. Call after `locomote`. */
  layContact(k: number, side: 1 | -1): void {
    this.contact.position.z = side * 0.86 * k;
    this.contact.scale.set(0.95 + 0.25 * k, 1, 0.95 + 1.3 * k);
  }

  /** Kneeling with both wrists cuffed behind the back. Call after `locomote`. */
  kneelBound(t: number, dt: number): void {
    const breathe = Math.sin(t * 1.9) * 0.012;
    this.hips.position.y = 0.53;
    this.hips.rotation.set(-0.1 + breathe, 0, 0);
    this.head.rotation.set(-0.42 + breathe * 2, Math.sin(t * 0.7) * 0.18, 0);
    for (const [s, leg, knee] of [[-1, this.legL, this.kneeL], [1, this.legR, this.kneeR]] as const) {
      leg.position.y = 0.51;
      leg.rotation.x = 0;
      leg.rotation.z = s * 0.1;
      knee.rotation.x = -Math.PI / 2 + 0.06;
    }
    this.poseArm(this.shoulderL, this.elbowL, -0.62, 0, 0.42, 0.12, dt, 14);
    this.poseArm(this.shoulderR, this.elbowR, -0.62, 0, -0.42, 0.12, dt, 14);
  }

  relaxArms(swing: number, dt: number, breathe: number): void {
    this.poseArm(this.shoulderL, this.elbowL, -swing * 0.85, 0, -0.1 - breathe, 0.25 + Math.abs(swing) * 0.7, dt);
    this.poseArm(this.shoulderR, this.elbowR, swing * 0.85, 0, 0.1 + breathe, 0.25 + Math.abs(swing) * 0.7, dt);
  }

  poseArm(shoulder: THREE.Group, elbow: THREE.Group, x: number, y: number, z: number, bend: number, dt: number, speed = 16): void {
    shoulder.rotation.x = damp(shoulder.rotation.x, x, speed, dt);
    shoulder.rotation.y = damp(shoulder.rotation.y, y, speed, dt);
    shoulder.rotation.z = damp(shoulder.rotation.z, z, speed, dt);
    elbow.rotation.x = damp(elbow.rotation.x, bend, speed, dt);
  }

  /**
   * Two-bone reach: puts the hand on a world point, or stretches towards it when it is out of range.
   * The elbow always breaks downwards. Call after the hips are posed.
   */
  reach(side: 'L' | 'R', target: THREE.Vector3, dt: number, speed = 18): void {
    const [shoulder, elbow] = side === 'L' ? [this.shoulderL, this.elbowL] : [this.shoulderR, this.elbowR];
    this.hips.updateWorldMatrix(true, false);
    const d = this.hips.worldToLocal(reachPoint.copy(target)).sub(shoulder.position);
    const dist = Math.min(UPPER_ARM + FORE_ARM - 0.004, Math.max(0.16, d.length()));
    d.normalize();
    const bend = Math.PI - Math.acos((UPPER_ARM ** 2 + FORE_ARM ** 2 - dist ** 2) / (2 * UPPER_ARM * FORE_ARM));
    const lead = Math.acos((UPPER_ARM ** 2 + dist ** 2 - FORE_ARM ** 2) / (2 * UPPER_ARM * dist));
    this.poseArm(shoulder, elbow, Math.acos(Math.max(-1, Math.min(1, -d.y))) - lead, Math.atan2(-d.x, -d.z), 0, bend, dt, speed);
  }

  /** Lowers the pelvis to `h` above the floor with the thighs level and both feet flat. Call after `locomote`. */
  sit(h: number, k: number, splay: number): void {
    const drop = HIP_Y - (HIP_Y + (h / this.root.scale.y - HIP_Y) * k);
    const thigh = (Math.PI / 2 - Math.asin(clamp01((h - 0.49) / THIGH))) * k;
    this.hips.position.y = HIP_Y - drop;
    for (const [s, leg, knee] of [[-1, this.legL, this.kneeL], [1, this.legR, this.kneeR]] as const) {
      leg.position.y = HIP_Y - 0.02 - drop;
      leg.rotation.x = thigh;
      leg.rotation.z = s * splay * k;
      knee.rotation.x = -thigh;
    }
  }

  /** Astride a sportbike: hips on the saddle, chest over the tank, boots on the rear-sets. Grips are world points. */
  straddle(left: THREE.Vector3, right: THREE.Vector3, tuck: number, look: number, dt: number): void {
    this.contact.visible = false;
    this.hips.position.set(0, 0.9, 0.25);
    this.hips.rotation.set(-0.62 - tuck * 0.22, 0, 0);
    this.head.rotation.set(0.42 + tuck * 0.2, look, 0);
    for (const [s, leg, knee] of [[-1, this.legL, this.kneeL], [1, this.legR, this.kneeR]] as const) {
      leg.position.set(s * 0.1, 0.88, 0.25);
      leg.rotation.set(1.12, 0, s * 0.27);
      knee.rotation.x = -1.72;
    }
    this.reach('L', left, dt, 60);
    this.reach('R', right, dt, 60);
  }

  /** Fists up, weight on the back foot. */
  guard(t: number, dt: number): void {
    const bob = Math.sin(t * 7) * 0.03;
    this.hips.rotation.x -= 0.1;
    this.hips.position.y -= 0.03 - bob * 0.3;
    this.poseArm(this.shoulderL, this.elbowL, 1.0 + bob, -0.2, 0, 1.75, dt, 16);
    this.poseArm(this.shoulderR, this.elbowR, 0.75 - bob, 0.15, 0, 2.05, dt, 16);
  }

  /** One blow or the recoil from one, `k` running 0..1 over its length. Overrides whatever pose came before. */
  strike(kind: 'punch' | 'kick' | 'hurt', k: number, dt: number): void {
    const ramp = (a: number, b: number): number => {
      const v = clamp01((k - a) / (b - a));
      return v * v * (3 - 2 * v);
    };
    if (kind === 'hurt') {
      const jolt = Math.sin(Math.sqrt(clamp01(k)) * Math.PI);
      this.hips.rotation.x += 0.42 * jolt;
      this.hips.rotation.y += 0.35 * jolt;
      this.head.rotation.x += 0.4 * jolt;
      this.head.rotation.y = -0.5 * jolt;
      this.poseArm(this.shoulderL, this.elbowL, 0.55 * jolt, 0, -0.75 * jolt, 0.9, dt, 30);
      this.poseArm(this.shoulderR, this.elbowR, 0.75 * jolt, 0, 0.6 * jolt, 1.1, dt, 30);
      return;
    }
    if (kind === 'punch') {
      // Right cross: the hips load, whip round and carry the shoulder through
      const load = ramp(0, 0.22) - ramp(0.22, 0.45);
      const out = ramp(0.2, 0.45) - ramp(0.62, 1);
      this.hips.rotation.y = -0.45 * load + 0.62 * out;
      this.hips.rotation.x -= 0.2 * out;
      this.head.rotation.y = -this.hips.rotation.y * 0.8;
      this.poseArm(this.shoulderR, this.elbowR, 0.35 + 1.2 * out, 0.3 * out, 0.25 * load, 2.05 - 1.95 * out, dt, 48);
      this.poseArm(this.shoulderL, this.elbowL, 0.95, -0.25, 0, 2.1, dt, 30);
      this.legL.rotation.x += 0.32 * out;
      this.kneeL.rotation.x -= 0.26 * out;
      this.legR.rotation.x -= 0.3 * out;
      return;
    }
    // Front kick: knee up, snap, recoil
    const chamber = ramp(0, 0.3) - ramp(0.68, 1);
    const snap = ramp(0.28, 0.44) - ramp(0.54, 0.74);
    this.hips.rotation.x += 0.34 * snap + 0.06 * chamber;
    this.hips.rotation.y = 0.35 * snap;
    this.head.rotation.x -= 0.26 * snap;
    this.legR.rotation.x = 1.25 * chamber + 0.38 * snap;
    this.kneeR.rotation.x = -1.75 * chamber + 1.7 * snap;
    this.legL.rotation.x = -0.1 * chamber;
    this.kneeL.rotation.x = -0.14 * chamber;
    this.poseArm(this.shoulderL, this.elbowL, 0.85 - 0.3 * snap, -0.1, -0.25 * chamber, 1.8, dt, 24);
    this.poseArm(this.shoulderR, this.elbowR, 0.5 - 0.9 * snap, 0, 0.35 * chamber, 1.5, dt, 24);
  }

  aimArms(pitch: number, twoHanded: boolean, dt: number): void {
    const up = Math.PI / 2 + pitch - this.hips.rotation.x;
    this.poseArm(this.shoulderR, this.elbowR, up - 0.08, 0.1, 0, 0.08, dt, 22);
    this.poseArm(this.shoulderL, this.elbowL, up - 0.12, twoHanded ? -0.62 : -0.52, 0, twoHanded ? 0.22 : 0.12, dt, 22);
  }
}

/* ------------------------------------------------------------------ */
/* Weapons                                                             */
/* ------------------------------------------------------------------ */

type GunId = Exclude<WeaponId, 'none'>;
const GUNS: readonly GunId[] = ['pistol', 'smg', 'shotgun', 'rifle'];
const MUZZLE_Z: Record<WeaponId, number> = { none: 0, pistol: -0.2, smg: -0.47, shotgun: -0.773, rifle: -0.683 };
const BORE_Y: Record<WeaponId, number> = { none: 0.058, pistol: 0.058, smg: 0.058, shotgun: 0.07, rifle: 0.062 };
/** First-person feel: sight line height, kick, and where the support hand holds the gun. */
const HANDLING: Record<GunId, { sight: number; kick: number; hand: [number, number] }> = {
  pistol: { sight: -0.09, kick: 1, hand: [-0.062, -0.005] },
  smg: { sight: -0.136, kick: 0.55, hand: [-0.02, -0.29] },
  shotgun: { sight: -0.105, kick: 1.5, hand: [-0.012, -0.36] },
  rifle: { sight: -0.138, kick: 0.5, hand: [0.012, -0.36] }
};
const muzzleOffset = (weapon: WeaponId, suppressed: boolean): number => MUZZLE_Z[weapon] - (suppressed ? SUPPRESSOR_LENGTH : 0);

/* ------------------------------------------------------------------ */
/* Character looks                                                     */
/* ------------------------------------------------------------------ */

const SKINS = [0xf0c09a, 0xd99c70, 0xa96f48, 0x7a4c32, 0xe8b084];
const HAIRS = [0x2a1c14, 0x5c3a20, 0xc79a4e, 0x111111, 0x8d3b22, 0x9a9490];

const COP_LOOK = (v: number): HumanLook => ({
  key: `police:${v % 3}`,
  skin: SKINS[(v * 2 + 1) % SKINS.length],
  hair: HAIRS[v % 2],
  top: 0x1d2f57,
  under: 0x182747,
  sleeve: 0x1d2f57,
  pants: 0x141d33,
  shoes: 0x0d0f13,
  dressTorso: (pb) => {
    pb.box(0x121722, 0, 0.3, 0, 0.36, 0.24, 0.31);
    pb.sphere(0xffcf4a, -0.085, 0.45, -0.15, 0.03, 1, 1.25, 0.5, 8);
    pb.box(0xeef2f8, 0.085, 0.45, -0.158, 0.08, 0.022, 0.01);
    pb.box(0x0c0e12, 0, 0.075, 0, 0.35, 0.06, 0.245);
    pb.box(0x0c0e12, 0.19, 0.02, 0, 0.05, 0.15, 0.09);
    pb.box(0x0c0e12, -0.18, 0.06, -0.06, 0.05, 0.09, 0.06);
    pb.box(0x2a2f38, 0.16, 0.5, -0.09, 0.04, 0.07, 0.03);
    pb.box(0xffcf4a, 0, 0.075, -0.125, 0.05, 0.045, 0.012);
    for (const s of [-1, 1]) pb.box(0xffcf4a, s * 0.2, 0.555, 0, 0.07, 0.012, 0.05);
  },
  dressHead: (pb) => {
    pb.cyl(0x15244a, 0, 0.285, 0.005, 0.15, 0.125, 0.07, 16);
    pb.cyl(0x15244a, 0, 0.325, 0.005, 0.155, 0.158, 0.025, 16);
    pb.box(0x0b0d11, 0, 0.252, -0.135, 0.17, 0.014, 0.09, { rx: 0.22 });
    pb.sphere(0xffcf4a, 0, 0.295, -0.135, 0.022, 1, 1.2, 0.5, 8);
    for (const s of [-1, 1]) pb.box(0x0b0d11, s * 0.044, 0.196, -0.12, 0.066, 0.038, 0.022);
    pb.box(0x0b0d11, 0, 0.204, -0.125, 0.03, 0.01, 0.014);
  }
});

const CLERK_LOOK = (v: number, buildingId: string | undefined): HumanLook => {
  const vest = buildingId === 'bank' ? 0x24324d : buildingId === 'jewelry_store' ? 0x4d1c34 : 0x1f9a63;
  const store = buildingId === 'corner_store';
  return {
    key: `clerk:${buildingId ?? 'x'}:${v % 5}`,
    skin: SKINS[v % SKINS.length],
    hair: HAIRS[(v * 3 + 1) % HAIRS.length],
    longHair: v % 2 === 0,
    top: 0xf4efe6,
    under: vest,
    sleeve: 0xf4efe6,
    shortSleeve: store,
    pants: 0x2c3038,
    shoes: 0x1a1a1d,
    dressTorso: (pb) => {
      // Vest / apron with name badge
      pb.cyl(vest, 0, 0.27, 0, 0.196, 0.172, 0.36, 14);
      if (store) {
        pb.box(vest, 0, 0.0, -0.13, 0.3, 0.3, 0.03);
        pb.box(0xf3c63c, 0, 0.4, -0.196, 0.14, 0.05, 0.01);
      } else {
        pb.box(0xd4a028, 0, 0.44, -0.176, 0.045, 0.2, 0.012);
        pb.box(0xf4efe6, 0, 0.555, -0.08, 0.13, 0.04, 0.05);
      }
      pb.box(0xffffff, 0.09, 0.36, -0.178, 0.075, 0.036, 0.014);
      pb.box(0xd43b30, 0.09, 0.368, -0.186, 0.06, 0.009, 0.004);
    }
  };
};

const CIV_LOOK = (v: number): HumanLook => {
  const tops = [0xff7f50, 0x2fb5a8, 0xf6c445, 0xef5d8a, 0x4c8fd6, 0xf5efe2, 0x8bc34a, 0xb479d9];
  const pants = [0xe8d6b0, 0x3f5f86, 0xf2ece0, 0x7a6a55, 0x274b5e];
  const shorts = v % 3 !== 0;
  const top = tops[v % tops.length];
  return {
    key: `civ:${v % 40}`,
    skin: SKINS[(v * 3) % SKINS.length],
    hair: HAIRS[(v * 5 + 2) % HAIRS.length],
    longHair: v % 2 === 1,
    top,
    under: v % 2 ? 0xfaf5ea : top,
    sleeve: top,
    shortSleeve: true,
    pants: pants[(v * 2) % pants.length],
    shorts,
    shoes: [0xf5f1e8, 0xb5703d, 0x2d3440][v % 3],
    dressTorso: (pb) => {
      // Aloha-print blossoms
      if (v % 2) return;
      for (let i = 0; i < 12; i++) {
        const a = i * 2.4;
        pb.sphere(i % 2 ? 0xfff6e0 : 0x1f7a6d, Math.sin(a) * 0.175, 0.14 + (i % 5) * 0.075, Math.cos(a) * 0.175, 0.028, 1, 1, 1, 6);
      }
    },
    dressHead: (pb) => {
      if (v % 4 === 0) {
        pb.cyl(0xe8cf96, 0, 0.262, 0, 0.235, 0.235, 0.014, 20);
        pb.cyl(0xe8cf96, 0, 0.305, 0, 0.1, 0.125, 0.085, 16);
        pb.cyl(0xd9533c, 0, 0.277, 0, 0.128, 0.13, 0.024, 16);
      } else if (v % 4 === 1) {
        for (const s of [-1, 1]) pb.box(0x14161a, s * 0.044, 0.196, -0.121, 0.06, 0.036, 0.018);
        pb.box(0x14161a, 0, 0.204, -0.125, 0.03, 0.009, 0.012);
      }
    }
  };
};

/** Long-sleeved everyday wear: button-down, hoodie or polo with proper trousers. */
const CASUAL_LOOK = (v: number): HumanLook => {
  const kind = v % 3;
  const top = [0xdfe8f2, 0x39506b, 0x7b2f3c, 0xc9d8c2, 0x55606e, 0xd98a4a, 0x2f6b63][v % 7];
  const under = kind === 1 ? 0xe9e5dc : top;
  return {
    key: `casual:${v % 42}`,
    skin: SKINS[(v * 2 + 1) % SKINS.length],
    hair: HAIRS[(v * 3 + 1) % (HAIRS.length - 1)],
    longHair: v % 4 === 1,
    top, under, sleeve: top,
    shortSleeve: kind === 2,
    pants: [0x2f3a4c, 0x8a7a5e, 0x23262d, 0x4a5a72][(v * 3) % 4],
    shoes: [0x5a3a24, 0xf0ece4, 0x1d1f24][v % 3],
    dressTorso: (pb) => {
      if (kind === 1) {
        // Hood down the back, drawstrings and a pouch pocket
        pb.sphere(top, 0, 0.565, 0.075, 0.125, 1.15, 0.7, 0.95, 16);
        for (const s of [-1, 1]) pb.capsule(0xf2efe6, s * 0.035, 0.46, -0.186, 0.006, 0.1);
        pb.box(top, 0, 0.19, -0.168, 0.2, 0.11, 0.022, { rx: -0.06 });
        return;
      }
      for (const s of [-1, 1]) pb.box(top, s * 0.05, 0.575, -0.066, 0.075, 0.035, 0.05, { rz: s * 0.35, rx: -0.2 });
      for (let i = 0; i < (kind ? 2 : 6); i++) pb.sphere(0xf7f4ec, 0, 0.5 - i * 0.068, -0.192 + i * 0.0045, 0.0075, 1, 1, 0.5, 8);
      pb.box(under, -0.09, 0.4, -0.176, 0.07, 0.07, 0.014, { rx: -0.07 });
    },
    dressHead: (pb) => {
      if (v % 5 !== 2) return;
      for (const s of [-1, 1]) pb.add(new THREE.TorusGeometry(0.027, 0.0035, 6, 18), 0x1b1d22, s * 0.043, 0.195, -0.128);
      pb.box(0x1b1d22, 0, 0.198, -0.13, 0.03, 0.005, 0.005);
    }
  };
};

/** Gym regular: bare arms, tank top stretched over a barrel chest, chain. */
const BRUISER_LOOK = (v: number): HumanLook => {
  const skin = SKINS[(v * 2 + 1) % SKINS.length];
  const top = [0x16181d, 0xf1ede4, 0x6d1f2a, 0x2b3c33][v % 4];
  return {
    key: `bruiser:${v % 20}`,
    skin,
    hair: HAIRS[v % 2 ? 3 : 0],
    top, under: top, sleeve: skin,
    shortSleeve: true,
    pants: [0x2a2d33, 0x3c4a35, 0x1b2740][v % 3],
    shoes: 0x17181b,
    build: { trunk: 1.24, depth: 1.18, arm: 1.5, leg: 1.16 },
    dressTorso: (pb) => {
      for (const s of [-1, 1]) {
        // Pectorals under the cloth, trapezius up to the neck, deltoids outside the straps
        pb.sphere(top, s * 0.078, 0.405, -0.118, 0.098, 1, 0.78, 0.72, 20);
        pb.capsule(skin, s * 0.1, 0.545, 0.012, 0.05, 0.1, { rz: s * 1.05 });
        pb.sphere(skin, s * 0.2, 0.485, 0, 0.082, 0.95, 1, 1, 18);
      }
      pb.cyl(skin, 0, 0.575, 0, 0.066, 0.09, 0.09, 18);
      pb.add(new THREE.TorusGeometry(0.088, 0.0065, 8, 30), 0xe0b04a, 0, 0.525, -0.045, { rx: 1.05 });
    },
    dressHead: (pb) => {
      // Cropped beard along the jaw
      pb.sphere(HAIRS[v % 2 ? 3 : 0], 0, 0.1, -0.034, 0.081, 0.97, 0.62, 1, 18);
      pb.box(0x8d4b41, 0, 0.122, -0.114, 0.042, 0.009, 0.01);
      if (v % 2) pb.cyl(0x17191e, 0, 0.262, 0.004, 0.122, 0.126, 0.05, 22);
    }
  };
};

/** Early-morning runner: spare frame, silver hair, zipped track jacket with piping. */
const AGILE_ELDER_LOOK = (v: number): HumanLook => {
  const top = [0x1f4f8f, 0xb3282d, 0x1c6b55, 0x2c2f3a][v % 4];
  return {
    key: `agile:${v % 20}`,
    skin: SKINS[(v * 2) % SKINS.length],
    hair: 0xc9ced3,
    top, under: top, sleeve: top,
    pants: 0x23262e,
    shoes: [0xf2f4f6, 0xd8f04a][v % 2],
    build: { trunk: 0.92, depth: 0.86, arm: 0.88, leg: 0.88 },
    dressTorso: (pb) => {
      pb.cyl(top, 0, 0.575, 0, 0.078, 0.086, 0.07, 20);
      pb.box(0xe8ebee, 0, 0.335, -0.187, 0.01, 0.42, 0.012, { rx: -0.076 });
      for (const s of [-1, 1]) {
        pb.capsule(0xf4f6f8, s * 0.15, 0.49, -0.092, 0.0085, 0.12, { rz: s * 1.05 });
        pb.box(0xf4f6f8, s * 0.17, 0.29, -0.06, 0.012, 0.34, 0.02, { ry: s * 0.6 });
      }
    },
    dressHead: (pb) => {
      // Sweatband, silver brows and temples
      pb.cyl(0xf4f6f8, 0, 0.25, 0.002, 0.1235, 0.125, 0.032, 26);
      for (const s of [-1, 1]) pb.capsule(0xc9ced3, s * 0.104, 0.175, 0.012, 0.014, 0.045);
    }
  };
};

/** Frail pensioner: beige cardigan over a pale shirt, thinning grey hair, spectacles. */
const WEAK_ELDER_LOOK = (v: number): HumanLook => ({
  key: `weak:${v % 20}`,
  skin: SKINS[(v * 3) % SKINS.length],
  hair: [0xa7a5a0, 0xbdbbb6, 0x8f8d89][v % 3],
  longHair: v % 2 === 1,
  top: 0xcdb78f,
  under: 0xeeece4,
  sleeve: 0xcdb78f,
  pants: [0x6d6455, 0x59606a][v % 2],
  shoes: 0x4b3626,
  build: { trunk: 0.94, depth: 0.95, arm: 0.84, leg: 0.84 },
  dressTorso: (pb) => {
    for (const s of [-1, 1]) {
      // Ribbed cardigan edges either side of the shirt, patch pockets
      pb.box(0xb89f74, s * 0.066, 0.335, -0.184, 0.02, 0.4, 0.022, { rx: -0.076 });
      pb.box(0xbea67c, s * 0.115, 0.17, -0.138, 0.085, 0.085, 0.02, { ry: -s * 0.55 });
      pb.box(0xeeece4, s * 0.04, 0.575, -0.064, 0.06, 0.03, 0.045, { rz: s * 0.35 });
    }
    for (let i = 0; i < 4; i++) pb.sphere(0x6b4a2c, 0.066, 0.2 + i * 0.085, -0.19 - i * 0.0065, 0.0095, 1, 1, 0.5, 10);
  },
  dressHead: (pb) => {
    for (const s of [-1, 1]) pb.add(new THREE.TorusGeometry(0.028, 0.0035, 6, 20), 0x8b6a3a, s * 0.043, 0.193, -0.129);
    pb.box(0x8b6a3a, 0, 0.196, -0.131, 0.03, 0.005, 0.005);
  }
});

const GUEST_LOOKS: Record<NpcArchetype, (v: number) => HumanLook> = {
  bruiser: BRUISER_LOOK,
  agile_elder: AGILE_ELDER_LOOK,
  weak_elder: WEAK_ELDER_LOOK,
  average: (v) => (v % 5 < 2 ? CIV_LOOK(v) : CASUAL_LOOK(v))
};
/** Stature, and how far the spine bends forward. */
const STATURE: Record<NpcArchetype, { w: number; h: number; stoop: number }> = {
  bruiser: { w: 1.07, h: 1.07, stoop: 0 },
  agile_elder: { w: 0.97, h: 0.98, stoop: 0 },
  weak_elder: { w: 0.95, h: 0.92, stoop: 0.3 },
  average: { w: 1, h: 1, stoop: 0 }
};

const RAIDER_LOOK = (v: number): HumanLook => ({
  key: `raider:${v % 3}`,
  skin: SKINS[(v * 2) % SKINS.length],
  hair: 0x111111,
  top: [0x1c1e24, 0x23221f, 0x1a2420][v % 3],
  under: 0x101114,
  sleeve: [0x1c1e24, 0x23221f, 0x1a2420][v % 3],
  pants: [0x2b2d26, 0x1a1c22, 0x2c2622][v % 3],
  shoes: 0x0d0e10,
  dressTorso: (pb) => {
    // Hood bunched at the neck, plate carrier with mag pouches, crimson armband
    pb.sphere([0x1c1e24, 0x23221f, 0x1a2420][v % 3], 0, 0.57, 0.07, 0.13, 1.15, 0.75, 0.95, 14);
    pb.box(0x2e3328, 0, 0.33, 0, 0.35, 0.3, 0.33);
    pb.box(0x3a4032, 0, 0.42, -0.172, 0.24, 0.1, 0.02);
    for (let i = -1; i <= 1; i++) pb.box(0x20241c, i * 0.095, 0.25, -0.18, 0.078, 0.13, 0.045);
    for (const s of [-1, 1]) pb.box(0x2e3328, s * 0.11, 0.51, 0, 0.06, 0.05, 0.27);
    pb.box(0x0c0d0f, 0, 0.075, 0, 0.35, 0.055, 0.245);
    pb.box(0x0c0d0f, 0.18, 0.0, -0.02, 0.05, 0.14, 0.1);
    pb.box(0x20241c, 0, 0.33, 0.2, 0.26, 0.28, 0.1);
  },
  dressHead: (pb) => {
    const red = 0xa3101c;
    pb.sphere(red, 0, 0.186, 0.004, 0.137, 0.93, 1.13, 1, 16);
    pb.sphere(red, 0, 0.115, -0.03, 0.092, 0.98, 0.82, 1, 12);
    pb.cyl(red, 0, 0.035, 0.004, 0.072, 0.084, 0.12, 12);
    pb.box(0x0b0b0d, 0, 0.198, -0.124, 0.17, 0.042, 0.03);
    for (const s of [-1, 1]) pb.sphere(0xffffff, s * 0.045, 0.198, -0.14, 0.014, 1.2, 0.7, 0.5, 8);
    pb.box(0x5d0810, 0, 0.112, -0.12, 0.06, 0.012, 0.012);
  }
});

const DEALER_LOOK = (v: number): HumanLook => ({
  key: `dealer:${v % 5}`,
  skin: SKINS[(v + 1) % SKINS.length],
  hair: HAIRS[(v * 3) % HAIRS.length],
  longHair: v % 2 === 1,
  top: 0xfbfaf6,
  under: 0xfbfaf6,
  sleeve: 0xfbfaf6,
  pants: 0x121317,
  shoes: 0x0a0a0c,
  dressTorso: (pb) => {
    // Black vest cut low over a crisp shirt, gold buttons, bow tie
    pb.cyl(0x121317, 0, 0.23, 0, 0.192, 0.17, 0.3, 14);
    for (const s of [-1, 1]) {
      pb.box(0x121317, s * 0.115, 0.44, -0.12, 0.09, 0.2, 0.08, { rz: s * 0.28 });
      pb.box(0x121317, s * 0.115, 0.44, 0.1, 0.12, 0.2, 0.09);
      pb.box(0xa3101c, s * 0.042, 0.545, -0.112, 0.062, 0.044, 0.024, { rz: s * 0.18 });
      pb.box(0xfbfaf6, s * 0.05, 0.585, -0.055, 0.07, 0.035, 0.05, { rz: s * 0.3 });
    }
    pb.box(0x7d0b15, 0, 0.545, -0.118, 0.022, 0.028, 0.026);
    for (let i = 0; i < 3; i++) pb.sphere(0xe0b04a, 0, 0.16 + i * 0.075, -0.188, 0.011, 1, 1, 0.6, 8);
    pb.box(0xe0b04a, 0.1, 0.36, -0.178, 0.07, 0.028, 0.012);
  }
});

/** Eyes, brows and smile of one of the cast, drawn on the surface of `castSkull`. */
function makeUp(pb: PartBuilder, brow: number, lips: number, iris: number, sleepy = 0): void {
  /** Fine line through face points, following the skin. */
  const line = (color: number, r: number, pts: ReadonlyArray<readonly [number, number]>, lift = 0.001): void => {
    const curve = new THREE.CatmullRomCurve3(pts.map(([x, y]) => new THREE.Vector3(x, y, faceZ(x, y, lift))));
    pb.add(new THREE.TubeGeometry(curve, 18, r, 7), color);
  };
  const open = 1 - sleepy * 0.14;
  for (const s of [-1, 1]) {
    const ex = s * 0.041;
    const ey = 0.184;
    const turn = -s * 0.36;
    const ball = (color: number, r: number, sy: number, x: number, y: number, lift: number, flat = 0.3): void => void pb.add(new THREE.SphereGeometry(r, 24, 16).scale(1, sy, flat).rotateY(turn), color, x, y, faceZ(x, y, lift));
    ball(0xfffdfb, 0.0245, 0.92 * open, ex, ey, -0.0035);
    ball(iris, 0.0168, 1.14 * open, ex - s * 0.001, ey - 0.0005, 0.0005);
    ball(0x140c12, 0.0092, 1.2 * open, ex - s * 0.001, ey, 0.0035);
    ball(0xffffff, 0.0042, 1, ex - 0.0055, ey + 0.007, 0.0062);
    ball(0xffffff, 0.0022, 1, ex + 0.005, ey - 0.007, 0.0058);
    // Lashes arch over the eye with a flick at the outer corner; brows sit high and relaxed
    line(0x1a1014, 0.0024, [[ex - s * 0.024, ey + 0.004], [ex - s * 0.013, ey + 0.0195 * open], [ex + s * 0.004, ey + 0.0235 * open], [ex + s * 0.019, ey + 0.015 * open], [ex + s * 0.031, ey + 0.009]], 0.0035);
    line(brow, 0.0021, [[ex - s * 0.02, 0.2175], [ex + s * 0.002, 0.2245], [ex + s * 0.024, 0.218]]);
  }
  line(lips, 0.0028, [[-0.018, 0.1295], [-0.009, 0.1262], [0, 0.1252], [0.009, 0.1262], [0.018, 0.1295]]);
  pb.add(new THREE.SphereGeometry(0.0095, 18, 12).scale(1.15, 0.42, 0.3), lips, 0, 0.1222, faceZ(0, 0.1222));
}

/** Fringe of tapered locks sweeping from a parting at `part` down to `tip` metres at the given brow positions. */
function fringe(pb: PartBuilder, color: number, ends: readonly number[], part: number, tip: number): void {
  for (const x of ends) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(part + (x - part) * 0.12, 0.338, -0.03),
      new THREE.Vector3(part + (x - part) * 0.55, 0.304, -0.092),
      new THREE.Vector3(x, 0.262, Math.min(-0.03, faceZ(x * 0.98, 0.262, 0.012))),
      new THREE.Vector3(x * 1.02, tip - Math.abs(x) * 0.12, Math.min(-0.03, faceZ(x, tip, 0.008)))
    ]);
    const geo = new THREE.TubeGeometry(curve, 20, 1, 10);
    const pos = geo.getAttribute('position');
    const at = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      const t = Math.floor(i / 11) / 20;
      curve.getPointAt(t, at);
      const r = 0.021 * Math.sqrt(Math.max(0.01, 1 - t ** 5)) * (1 - 0.35 * t);
      pos.setXYZ(i, at.x + (pos.getX(i) - at.x) * r * 1.15, at.y + (pos.getY(i) - at.y) * r, at.z + (pos.getZ(i) - at.z) * r * 0.7);
    }
    geo.computeVertexNormals();
    pb.add(geo, color);
  }
}

/** Flared skirt hung from the waist down to the knee. */
function skirt(pb: PartBuilder, color: number, hem: number, length: number, flare: number): void {
  const pts = [[0.13, 0.14], [0.145, 0.075], [0.166, 0.0], [0.178, -0.07], [0.178 + flare * 0.5, -length * 0.55], [0.178 + flare, -length]].map(([x, y]) => new THREE.Vector2(x, y));
  const geo = new THREE.LatheGeometry(pts, 36);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    // Soft pleats deepen towards the hem
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const k = clamp01(-pos.getY(i) / length) * 0.06;
    const f = 1 + Math.cos(Math.atan2(z, x) * 12) * k;
    pos.setXYZ(i, x * f, pos.getY(i), z * f * (BODICE_DEPTH + k * 2.4));
  }
  geo.computeVertexNormals();
  const inner = geo.clone();
  inner.scale(0.98, 1, 0.98);
  inner.index?.array.reverse();
  inner.computeVertexNormals();
  pb.add(geo, color);
  pb.add(inner, color);
  pb.add(new THREE.TorusGeometry(0.184 + flare, 0.007, 6, 40).rotateX(Math.PI / 2).scale(1, 1, 0.93), hem, 0, -length, 0);
}

const CAST_BUILD: Physique = { trunk: 0.88, depth: 0.92, arm: 0.7, leg: 0.78 };
type CastId = 'reina' | 'miyu' | 'karen';
const castId = (n: NpcState): CastId => (n.id === 'cast_miyu' ? 'miyu' : n.id === 'cast_karen' ? 'karen' : 'reina');

/** VELVET PALM regulars behind the bar. Each reads at a glance by colour and hair alone. */
const CAST_LOOKS: Record<CastId, HumanLook> = {
  // Cool and composed: high-necked wine dress, straight black hair to the shoulder blades
  reina: {
    key: 'cast:reina', gown: true, skin: 0xf3cdb0, hair: 0x17121c,
    top: 0x5a1228, under: 0x5a1228, sleeve: 0x4a0f22, pants: 0x1c1420, shoes: 0x16101a, build: CAST_BUILD,
    dressTorso: (pb) => {
      skirt(pb, 0x5a1228, 0x2c0813, 0.5, 0.045);
      // High neck with a silver choker, slim belt, asymmetric seam set with stones
      pb.cyl(0x5a1228, 0, 0.59, 0, 0.049, 0.056, 0.06, 26);
      pb.cyl(0xcfd6e2, 0, 0.616, 0, 0.051, 0.051, 0.008, 26);
      hoop(pb, 0x1b1016, 0.15, 0.036);
      pb.box(0xcfd6e2, 0, 0.15, onBodice(0, 0.15, 0.006), 0.04, 0.028, 0.008);
      for (let i = 0; i < 9; i++) {
        const x = -0.085 + i * 0.0105;
        const y = 0.475 - i * 0.033;
        pb.sphere(i % 2 ? 0xdfe6f2 : 0x9fb0cc, x, y, onBodice(x, y, 0.003), 0.0062, 1, 1, 0.7, 8);
      }
    },
    dressHead: (pb) => {
      makeUp(pb, 0x2a2028, 0xb0203f, 0x4a63a8, 1);
      for (const s of [-1, 1]) pb.capsule(0xdfe6f2, s * 0.107, 0.122, 0.0, 0.0038, 0.05);
    },
    dressHair: (pb) => {
      const c = 0x17121c;
      pb.sphere(c, 0, 0.222, 0.018, 0.13, 0.97, 0.97, 1.04, 28);
      // Side-parted fringe and two curtains framing the face
      fringe(pb, c, [-0.1, -0.07, -0.038, 0.0, 0.036, 0.068, 0.098], -0.035, 0.232);
      for (const s of [-1, 1]) {
        pb.capsule(c, s * 0.109, 0.135, -0.02, 0.031, 0.24, { rx: 0.03, rz: s * 0.05 });
        pb.capsule(c, s * 0.092, 0.05, 0.05, 0.05, 0.34, { rx: -0.05 });
      }
      pb.capsule(c, 0, 0.03, 0.085, 0.072, 0.38, { rx: -0.05 });
      pb.capsule(0x3a3148, 0.03, 0.335, 0.0, 0.008, 0.11, { rx: Math.PI / 2 + 0.1 });
    }
  },
  // Bright and playful: pastel pink, puffed sleeves, bouncing twin tails with bows
  miyu: {
    key: 'cast:miyu', gown: true, skin: 0xfad6bd, hair: 0xa9663f,
    top: 0xffa9c6, under: 0xfff4f8, sleeve: 0xffa9c6, shortSleeve: true, pants: 0xfff0f4, shoes: 0xff7fa9, build: CAST_BUILD,
    dressTorso: (pb) => {
      skirt(pb, 0xffa9c6, 0xffffff, 0.44, 0.115);
      hoop(pb, 0xffffff, 0.15, 0.03);
      for (const s of [-1, 1]) {
        // Puffed sleeves, round white collar, ribbon tied under it
        pb.sphere(0xffb9d1, s * 0.232, 0.448, 0, 0.078, 1, 0.92, 1.08, 20);
        pb.add(new THREE.SphereGeometry(0.052, 20, 12).scale(1.05, 0.28, 0.8), 0xffffff, s * 0.046, 0.543, -0.05, { rx: -0.5, rz: s * 0.2 });
        pb.sphere(0xff4d88, s * 0.027, 0.508, onBodice(0, 0.5, 0.012), 0.024, 1.2, 0.72, 0.4, 14);
        pb.capsule(0xff4d88, s * 0.014, 0.458, onBodice(0, 0.455, 0.006), 0.0075, 0.055, { rz: s * 0.22 });
      }
      pb.sphere(0xff2f74, 0, 0.508, onBodice(0, 0.5, 0.018), 0.011, 1, 1, 0.8, 10);
      for (let i = 0; i < 3; i++) pb.sphere(0xffffff, 0, 0.395 - i * 0.07, onBodice(0, 0.395 - i * 0.07, 0.002), 0.008, 1, 1, 0.5, 10);
    },
    dressHead: (pb) => makeUp(pb, 0x7a4528, 0xf2557c, 0x9a5226),
    dressHair: (pb) => {
      const c = 0xa9663f;
      pb.sphere(c, 0, 0.222, 0.018, 0.128, 0.97, 0.97, 1.03, 28);
      fringe(pb, c, [-0.1, -0.074, -0.046, -0.016, 0.016, 0.046, 0.074, 0.1], 0, 0.222);
      for (const s of [-1, 1]) {
        pb.capsule(c, s * 0.107, 0.165, -0.03, 0.018, 0.1);
        // Tails swing out from high on the head and curl at the tips
        pb.sphere(c, s * 0.148, 0.255, 0.04, 0.045, 1, 1, 1, 16);
        pb.capsule(c, s * 0.192, 0.165, 0.045, 0.043, 0.13, { rz: s * 0.32 });
        pb.capsule(c, s * 0.215, 0.03, 0.045, 0.036, 0.12, { rz: -s * 0.1 });
        pb.sphere(c, s * 0.196, -0.055, 0.03, 0.03, 1, 1, 1, 12);
        for (const k of [-1, 1]) pb.sphere(0xff5b93, s * 0.135 + k * 0.028, 0.298, 0.024, 0.026, 1.15, 0.8, 0.5, 12);
        pb.sphere(0xffffff, s * 0.135, 0.298, 0.014, 0.012, 1, 1, 1, 10);
      }
    }
  },
  // Warm and elegant: cream gown with gold sash, honey-blonde chignon and loose waves
  karen: {
    key: 'cast:karen', gown: true, skin: 0xeec19a, hair: 0xd0a058,
    top: 0xf4e7cc, under: 0xf4e7cc, sleeve: 0xf7eeda, pants: 0xe6d3ac, shoes: 0xd2a445, build: CAST_BUILD,
    dressTorso: (pb) => {
      skirt(pb, 0xf4e7cc, 0xd9ab4c, 0.54, 0.06);
      hoop(pb, 0xd9ab4c, 0.155, 0.062, 0.006);
      pb.sphere(0xf3d58c, 0.055, 0.155, onBodice(0.055, 0.155, 0.01), 0.022, 1, 1, 0.5, 16);
      for (const x of [0.05, 0.066]) pb.capsule(0xd9ab4c, x, 0.07, onBodice(x, 0.07, 0.01), 0.009, 0.1, { rz: 0.08 });
      // Draped neckline and a strand of pearls
      for (const s of [-1, 1]) for (let i = 0; i < 7; i++) {
        const x = s * (0.012 + i * 0.016);
        const y = 0.395 + i * 0.016;
        pb.sphere(0xe4cfa4, x, y, onBodice(x, y, 0.001), 0.013, 1.25, 0.8, 0.7, 10);
      }
      for (let i = 0; i < 17; i++) {
        const a = (i / 16 - 0.5) * 2.7;
        pb.sphere(0xfffaf0, Math.sin(a) * 0.066, 0.566 - Math.cos(a) * 0.02, -Math.cos(a) * 0.066 - 0.004, 0.0078, 1, 1, 1, 8);
      }
    },
    dressHead: (pb) => {
      makeUp(pb, 0x9a6c34, 0xd0584e, 0x5f8a4e, 0.5);
      for (const s of [-1, 1]) pb.sphere(0xfffaf0, s * 0.108, 0.148, 0.0, 0.0095, 1, 1, 1, 10);
    },
    dressHair: (pb) => {
      const c = 0xd0a058;
      pb.sphere(c, 0, 0.226, 0.018, 0.13, 0.98, 1, 1.04, 28);
      pb.sphere(c, 0, 0.318, 0.082, 0.07, 1.1, 0.95, 1, 20);
      pb.add(new THREE.TorusGeometry(0.056, 0.02, 10, 26), 0xe2b870, 0, 0.328, 0.088, { rx: -0.8 });
      pb.sphere(0xf3d58c, 0.066, 0.318, 0.052, 0.02, 1, 1, 1, 12);
      fringe(pb, c, [-0.108, -0.1, -0.088, -0.07, 0.092, 0.104], 0.05, 0.205);
      // One long wave falls over the left shoulder, a shorter curl on the right
      for (let i = 0; i < 6; i++) pb.sphere(i % 2 ? 0xe2b870 : c, -0.114 - Math.sin(i * 1.5) * 0.014, 0.165 - i * 0.052, -0.022 - i * 0.008, 0.03 - i * 0.0015, 1, 1.25, 1, 12);
      for (let i = 0; i < 3; i++) pb.sphere(c, 0.113 + Math.sin(i * 1.7) * 0.008, 0.165 - i * 0.04, -0.025, 0.018, 1, 1.25, 1, 10);
    }
  }
};

/** Anonymous commuter on two wheels: leathers and a full-face lid. */
const RIDER_LOOK = (v: number): HumanLook => {
  const top = [0x1a1c22, 0x2b2f38, 0x3a1518][v % 3];
  const lid = [0xf2f3f5, 0x16181d, 0xc8202c, 0x1f4fa8][v % 4];
  return {
    key: `moto:${v % 12}`, skin: SKINS[v % SKINS.length], hair: 0x111111,
    top, under: top, sleeve: top, pants: 0x17181c, shoes: 0x0e0f11,
    dressTorso: (pb) => {
      for (const s of [-1, 1]) pb.capsule(lid, s * 0.16, 0.4, 0.05, 0.014, 0.16, { rz: s * 0.2 });
      pb.sphere(top, 0, 0.44, 0.13, 0.1, 1.1, 1.3, 0.7, 16);
    },
    dressHead: (pb) => {
      pb.sphere(lid, 0, 0.19, 0.006, 0.158, 0.94, 1.04, 1.08, 26);
      pb.sphere(lid, 0, 0.1, -0.05, 0.11, 1.02, 0.7, 1.05, 20);
      pb.sphere(0x0b0d12, 0, 0.205, -0.05, 0.124, 1.02, 0.56, 1, 24);
      pb.box(top, 0, 0.345, 0.02, 0.03, 0.012, 0.2);
    },
    dressHair: () => undefined
  };
};

function lookFor(n: NpcState): HumanLook {
  const v = Math.abs(Math.floor(n.variant));
  const roleLook: Record<NpcRole, () => HumanLook> = {
    police: () => COP_LOOK(v),
    clerk: () => CLERK_LOOK(v, n.buildingId),
    civilian: () => GUEST_LOOKS[n.archetype](v),
    raider: () => RAIDER_LOOK(v),
    dealer: () => DEALER_LOOK(v),
    cast: () => CAST_LOOKS[castId(n)]
  };
  return roleLook[n.role]();
}

/* ------------------------------------------------------------------ */
/* Vehicles                                                            */
/* ------------------------------------------------------------------ */

const WHEEL_R = 0.36;
const FRONT_AXLE = -1.42;
const REAR_AXLE = 1.38;

/** Extrudes a side profile (x = car z, y = up) across the car's width, centred on x = 0. */
function extrudeProfile(shape: THREE.Shape, width: number, bevel = 0): THREE.BufferGeometry {
  const depth = width - bevel * 2;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelThickness: bevel,
    bevelSegments: 3,
    curveSegments: 14
  });
  geo.translate(0, 0, -depth / 2);
  geo.rotateY(-Math.PI / 2);
  return geo;
}

function polygon(points: Array<[number, number]>): THREE.Shape {
  const s = new THREE.Shape();
  points.forEach(([x, y], i) => (i === 0 ? s.moveTo(x, y) : s.lineTo(x, y)));
  s.closePath();
  return s;
}

/** Factory-worn sedan → sport coupe → widebody turbo, plus the cruiser. */
type TrafficStyle = 'saloon' | 'hatch' | 'suv';
type CarStyle = 'sedan' | 'coupe' | 'widebody' | 'super' | 'police' | TrafficStyle;
type WheelKind = 'steel' | 'alloy' | 'sport';

const TRAFFIC: readonly TrafficStyle[] = ['saloon', 'hatch', 'suv'];
const isTraffic = (s: CarStyle): s is TrafficStyle => (TRAFFIC as readonly string[]).includes(s);
/** Same id, same body: cheap hash instead of extra simulation state. */
const trafficStyle = (id: string): TrafficStyle => TRAFFIC[[...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % TRAFFIC.length];

const styleOf = (v: VehicleState): CarStyle =>
  v.kind === 'police' ? 'police' : v.kind === 'civilian' ? trafficStyle(v.id) : v.tuning.isSupercar ? 'super' : v.tuning.engineTier === 2 ? 'widebody' : v.tuning.engineTier === 1 ? 'coupe' : 'sedan';

const COUPE_LINE: Array<[number, number]> = [[-2.3, 0.4], [-2.33, 0.62], [-2.18, 0.79], [-1.5, 0.87], [-0.78, 0.93], [1.4, 0.98], [2.14, 0.99], [2.3, 0.84], [2.3, 0.42]];
const UPPER_LINE: Record<CarStyle, Array<[number, number]>> = {
  sedan: [[-2.26, 0.4], [-2.28, 0.66], [-2.2, 0.86], [-1.5, 0.94], [-0.92, 0.98], [1.42, 0.99], [2.18, 0.97], [2.27, 0.84], [2.26, 0.42]],
  coupe: COUPE_LINE,
  widebody: COUPE_LINE,
  super: [[-2.36, 0.3], [-2.44, 0.42], [-2.22, 0.62], [-1.86, 0.83], [-1.42, 0.86], [-0.96, 0.86], [0.8, 0.9], [1.4, 0.98], [2.12, 0.97], [2.36, 0.88], [2.3, 0.36]],
  saloon: [[-2.28, 0.4], [-2.33, 0.62], [-2.18, 0.82], [-1.5, 0.92], [-0.95, 0.97], [1.4, 1.01], [2.1, 1.0], [2.28, 0.86], [2.28, 0.42]],
  hatch: [[-2.16, 0.4], [-2.2, 0.64], [-2.05, 0.84], [-1.5, 0.95], [-1.0, 1.0], [1.4, 1.03], [1.98, 1.03], [2.1, 0.9], [2.1, 0.42]],
  suv: [[-2.26, 0.44], [-2.31, 0.76], [-2.2, 1.0], [-1.5, 1.08], [-0.98, 1.1], [1.4, 1.13], [2.16, 1.13], [2.26, 0.98], [2.26, 0.46]],
  police: [[-2.3, 0.4], [-2.34, 0.68], [-2.2, 0.85], [-1.5, 0.95], [-0.92, 1.0], [1.45, 1.03], [2.16, 1.02], [2.32, 0.9], [2.32, 0.42]]
};

interface Greenhouse {
  cowl: number;
  cowlY: number;
  roofF: number;
  roofR: number;
  roofY: number;
  tail: number;
  tailY: number;
  w: number;
}
const COUPE_CABIN: Greenhouse = { cowl: -0.74, cowlY: 0.92, roofF: 0.0, roofR: 0.72, roofY: 1.36, tail: 1.66, tailY: 0.97, w: 1.52 };
const CABIN: Record<CarStyle, Greenhouse> = {
  sedan: { cowl: -0.88, cowlY: 0.97, roofF: -0.22, roofR: 0.94, roofY: 1.45, tail: 1.5, tailY: 0.98, w: 1.54 },
  coupe: COUPE_CABIN,
  widebody: COUPE_CABIN,
  super: { cowl: -1.0, cowlY: 0.86, roofF: 0.02, roofR: 0.46, roofY: 1.2, tail: 1.78, tailY: 0.97, w: 1.42 },
  saloon: { cowl: -0.92, cowlY: 0.96, roofF: -0.12, roofR: 0.84, roofY: 1.42, tail: 1.68, tailY: 1.0, w: 1.55 },
  hatch: { cowl: -0.98, cowlY: 0.99, roofF: -0.24, roofR: 1.42, roofY: 1.5, tail: 1.98, tailY: 1.03, w: 1.56 },
  suv: { cowl: -0.94, cowlY: 1.09, roofF: -0.3, roofR: 1.66, roofY: 1.72, tail: 2.12, tailY: 1.13, w: 1.6 },
  police: { cowl: -0.9, cowlY: 0.99, roofF: -0.2, roofR: 0.92, roofY: 1.47, tail: 1.62, tailY: 1.02, w: 1.56 }
};

const CAR_WIDTH = 1.94;
const DOOR_FRONT = -0.62;
const DOOR_LENGTH = 1.24;
const SEAT_X = -0.37;
const CRIMSON = 0xb5121f;
const CREAM = 0xf6ead0;
const GOLD = 0xe0b04a;
/** Exotic: pearlescent violet over exposed carbon, lit from below. */
const EXOTIC = 0x5a1fc4;
const UNDERGLOW = 0xff2fb4;

function bodyShape(style: CarStyle): THREE.Shape {
  const s = new THREE.Shape();
  UPPER_LINE[style].forEach(([x, y], i) => (i === 0 ? s.moveTo(x, y) : s.lineTo(x, y)));
  const arch = 0.44;
  s.lineTo(2.18, 0.26);
  s.lineTo(REAR_AXLE + arch, 0.26);
  s.absarc(REAR_AXLE, WHEEL_R, arch, 0, Math.PI, false);
  s.lineTo(REAR_AXLE - arch, 0.22);
  s.lineTo(FRONT_AXLE + arch, 0.22);
  s.absarc(FRONT_AXLE, WHEEL_R, arch, 0, Math.PI, false);
  s.lineTo(FRONT_AXLE - arch, 0.26);
  s.lineTo(-2.2, 0.28);
  s.closePath();
  return s;
}

/** Thin ribbon that follows the bonnet/boot contour – used for racing stripes. */
function stripeShape(style: CarStyle, from: number, to: number): THREE.Shape {
  const pts = UPPER_LINE[style].slice(from, to);
  return polygon([...pts.map(([x, y]) => [x * 1.003, y + 0.012] as [number, number]), ...pts.reverse().map(([x, y]) => [x, y - 0.04] as [number, number])]);
}

/** Half ring that caps a wheel arch. */
function archShape(axle: number, inner: number, outer: number): THREE.Shape {
  const s = new THREE.Shape();
  s.absarc(axle, WHEEL_R, outer, -0.2, Math.PI + 0.2, false);
  s.absarc(axle, WHEEL_R, inner, Math.PI + 0.2, -0.2, true);
  s.closePath();
  return s;
}

interface VehicleGeometry {
  body: THREE.BufferGeometry;
  /** Bumpers, grille, handles and tailpipes: real metal instead of paint. */
  chrome: THREE.BufferGeometry;
  glass: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  tail: THREE.BufferGeometry;
  /** Driver door modelled around its front hinge line. */
  door: THREE.BufferGeometry;
  barRed?: THREE.BufferGeometry;
  barBlue?: THREE.BufferGeometry;
  exhaustGlow?: THREE.BufferGeometry;
  /** Clear covers standing proud of the lamp reflectors. */
  lens: THREE.BufferGeometry;
  /** Number plates, with 0..1 UVs for a printed texture. */
  plates: THREE.BufferGeometry;
}

/** Front and rear number plate faces. */
function buildPlates(style: CarStyle): THREE.BufferGeometry {
  const [rearY, rearZ] = style === 'super' ? [0.42, 2.392] : [0.565, style === 'hatch' ? 2.138 : 2.338];
  const faces = [new THREE.PlaneGeometry(0.44, 0.15).translate(0, rearY, rearZ)];
  // Supercars wear none in front: there is only air intake to screw it to
  if (style !== 'super') faces.push(new THREE.PlaneGeometry(0.44, 0.15).rotateY(Math.PI).translate(0, 0.4, -2.368));
  const merged = mergeGeometries(faces, false);
  faces.forEach((f) => f.dispose());
  return merged;
}

const PLATES = ['7KRB·204', '3LTY·881', '9GPM·777', '5BAY·016', '8DSK·452', '2NEN·309'];
function plateMaterial(lib: MaterialLibrary, id: string, police: boolean): THREE.MeshStandardMaterial {
  const hash = [...id].reduce((h, c) => (h * 33 + c.charCodeAt(0)) >>> 0, 5);
  const text = police ? `PBPD·${10 + (hash % 6)}` : PLATES[hash % PLATES.length];
  return lib.canvas(`plate:${text}`, 512, 174, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, police ? '#dfe6f4' : '#fbe3b4');
    g.addColorStop(0.55, '#fbf8ee');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#1d3a5f';
    ctx.lineWidth = 7;
    ctx.strokeRect(7, 7, w - 14, h - 14);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#b8352c';
    ctx.font = 'italic 700 30px Georgia, serif';
    ctx.fillText('Palm Bay', w / 2, 40);
    // Embossed characters: a light edge up-left of a dark face
    ctx.font = '900 96px "Arial Narrow", "Arial Black", Arial, sans-serif';
    for (const [o, c] of [[-3, 'rgba(255,255,255,0.9)'], [3, 'rgba(0,0,0,0.28)'], [0, '#1d3a5f']] as const) {
      ctx.fillStyle = c;
      ctx.fillText(text, w / 2 + o, 130 + o, w - 60);
    }
    ctx.fillStyle = '#6e737a';
    for (const x of [40, w - 40]) for (const y of [28, h - 24]) {
      ctx.beginPath();
      ctx.arc(x, y, 7, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

function buildVehicleGeometry(style: CarStyle): VehicleGeometry {
  const W = CAR_WIDTH;
  const wide = style === 'widebody';
  const sport = style === 'coupe' || wide;
  const sedan = style === 'sedan';
  const police = style === 'police';
  const exotic = style === 'super';
  const traffic = isTraffic(style);
  // Traffic is modelled in white; the material multiplies in each car's own colour
  const paint = exotic ? EXOTIC : traffic ? 0xffffff : sport ? CRIMSON : police ? 0x14171c : 0xcdb68c;
  const trim = 0x101215;
  const pb = new PartBuilder();
  const bright = new PartBuilder();
  pb.add(extrudeProfile(bodyShape(style), W, 0.07), paint);
  // Dark underbody fills the arches
  pb.box(0x0c0d0f, 0, 0.34, 0, W - 0.5, 0.26, 4.3);
  const g = CABIN[style];
  const glass = new PartBuilder();
  glass.add(extrudeProfile(polygon([[g.cowl, g.cowlY - 0.05], [g.roofF, g.roofY], [g.roofR, g.roofY], [g.tail, g.tailY - 0.05]]), g.w, 0.05), 0xffffff);
  // Roof skin, pillars
  const roofColor = police ? 0xf1f3f5 : exotic ? 0x15181d : paint;
  pb.add(extrudeProfile(polygon([[g.roofF - 0.09, g.roofY - 0.05], [g.roofF + 0.04, g.roofY + 0.045], [g.roofR - 0.05, g.roofY + 0.045], [g.roofR + 0.12, g.roofY - 0.05]]), g.w + 0.02, 0.03), roofColor);
  const chrome = sedan ? 0xa9aaa6 : 0xe6eaed;
  for (const s of [-1, 1]) {
    const aLen = Math.hypot(g.roofF - g.cowl, g.roofY - g.cowlY);
    pb.box(roofColor, s * (g.w / 2 - 0.015), (g.cowlY + g.roofY) / 2, (g.cowl + g.roofF) / 2, 0.06, 0.07, aLen + 0.06, { rx: -Math.atan2(g.roofY - g.cowlY, g.roofF - g.cowl) });
    const cp = extrudeProfile(polygon([[g.roofR - 0.12, g.roofY], [g.roofR + 0.06, g.roofY], [g.tail, g.tailY - 0.04], [g.roofR + 0.28, g.tailY - 0.04]]), 0.05);
    pb.add(cp, roofColor, s * (g.w / 2 - 0.012), 0, 0);
    pb.box(roofColor, s * (g.w / 2 - 0.012), (g.cowlY + g.roofY) / 2, sedan ? 0.42 : 0.34, 0.05, g.roofY - g.cowlY, 0.09);
    // Mirrors, door seams, handles, sill
    // Mirror: stalk, rounded shell and a real reflecting face toward the driver
    const mx = s * (W / 2 + 0.05);
    const mz = g.cowl + 0.32;
    pb.box(trim, s * (W / 2 - 0.03), g.cowlY + 0.065, mz, 0.12, 0.025, 0.05, { rz: s * 0.35 });
    pb.sphere(sedan ? trim : paint, mx, g.cowlY + 0.125, mz, 0.1, 1, 0.62, 0.62, 18);
    pb.box(trim, mx, g.cowlY + 0.125, mz + 0.043, 0.172, 0.104, 0.024);
    bright.box(0xe9eef2, mx, g.cowlY + 0.125, mz + 0.056, 0.154, 0.088, 0.004, { ry: -s * 0.08 });
    if (s > 0) {
      pb.box(trim, s * (W / 2 + 0.001), 0.62, DOOR_FRONT, 0.012, 0.52, 0.014);
      pb.box(trim, s * (W / 2 + 0.001), 0.62, DOOR_FRONT + DOOR_LENGTH, 0.012, 0.52, 0.014);
      bright.box(chrome, s * (W / 2 + 0.012), 0.8, 0.46, 0.02, 0.03, 0.15);
    }
    pb.box(trim, s * (W / 2 - 0.02), 0.25, 0, 0.08, 0.09, 1.9);
  }
  // Behind the driver door: dark aperture, sill plate, seat base and door-jamb striker
  const jamb = -W / 2 - 0.002;
  pb.box(0x08090b, jamb, 0.62, DOOR_FRONT + DOOR_LENGTH / 2, 0.01, 0.56, DOOR_LENGTH - 0.04);
  pb.box(0x3b2f2a, jamb - 0.003, 0.72, 0.24, 0.01, 0.2, 0.52);
  pb.box(0x5a4a40, jamb - 0.004, 0.82, 0.46, 0.01, 0.2, 0.1, { rx: 0.18 });
  pb.box(0x8c979f, jamb - 0.004, 0.365, DOOR_FRONT + DOOR_LENGTH / 2, 0.012, 0.035, DOOR_LENGTH - 0.08);
  pb.box(0xd5dade, jamb - 0.004, 0.66, DOOR_FRONT + DOOR_LENGTH - 0.05, 0.012, 0.09, 0.04);
  // Bumpers, grille, plates
  const bumper = sedan ? 0x9d9f9b : trim;
  (sedan ? bright : pb).box(bumper, 0, 0.4, -2.3, W - 0.2, 0.16, 0.12);
  (sedan ? bright : pb).box(bumper, 0, 0.4, 2.29, W - 0.2, 0.16, 0.12);
  if (!exotic) pb.box(0x07080a, 0, 0.62, style === 'hatch' ? -2.19 : -2.315, sedan ? 1.0 : 1.2, 0.17, 0.05);
  if (!exotic) {
    // Fine slats in a bright surround, with a round badge
    const gz = style === 'hatch' ? -2.218 : -2.345;
    const gw = sedan ? 0.98 : 1.18;
    for (let i = 0; i < 6; i++) bright.box(chrome, 0, 0.553 + i * 0.027, gz, gw, 0.0075, 0.02);
    for (const x of [-0.5, -0.17, 0.17, 0.5]) pb.box(0x0b0c0e, x * gw * 0.92, 0.62, gz - 0.004, 0.008, 0.16, 0.02);
    for (const y of [0.533, 0.707]) bright.box(chrome, 0, y, gz - 0.004, gw + 0.03, 0.013, 0.034);
    for (const s of [-1, 1]) bright.box(chrome, s * (gw / 2 + 0.008), 0.62, gz - 0.004, 0.013, 0.187, 0.034);
    bright.cyl(chrome, 0, 0.62, gz - 0.016, 0.044, 0.044, 0.014, 24, { rx: Math.PI / 2 });
    pb.cyl(police ? 0x1d4ed8 : CRIMSON, 0, 0.62, gz - 0.0235, 0.033, 0.033, 0.006, 24, { rx: Math.PI / 2 });
  }
  for (const s of [-1, 1]) {
    // Bright beltline moulding and headlamp bezels catch the low sun
    if (!police && !exotic) bright.box(chrome, s * (g.w / 2 + 0.03), g.cowlY + 0.01, (g.cowl + g.tail) / 2, 0.018, 0.018, g.tail - g.cowl - 0.2);
    if (sedan) for (const o of [0.6, 0.82]) bright.add(new THREE.TorusGeometry(0.095, 0.014, 6, 20), chrome, s * o, 0.67, -2.325);
    else if (!exotic && !traffic) for (const y of [0.56, 0.72]) bright.box(chrome, s * 0.76, y, -2.32, 0.33, 0.014, 0.06);
  }
  if (!exotic) {
    const pz = style === 'hatch' ? 2.115 : 2.315;
    pb.box(trim, 0, 0.565, pz, 0.48, 0.18, 0.03);
    pb.box(trim, 0, 0.67, pz + 0.01, 0.3, 0.025, 0.05);
  }
  // Cabin interior: seats, dash, wheel
  pb.box(0x211a18, 0, g.cowlY - 0.02, g.cowl + 0.3, 1.36, 0.16, 0.3);
  const seatTop = g.roofY - 0.36;
  for (const s of [-1, 1]) {
    pb.box(0x6b5648, s * 0.37, 0.76, 0.28, 0.5, 0.18, 0.5);
    pb.box(0x6b5648, s * 0.37, seatTop, 0.6, 0.48, 0.52, 0.12, { rx: 0.18 });
    pb.box(0x5a473b, s * 0.37, seatTop + 0.3, 0.66, 0.24, 0.13, 0.08, { rx: 0.18 });
  }
  for (const s of [-1, 1]) {
    // Bolsters, piping, headrest posts and belts
    for (const e of [-1, 1]) {
      pb.box(0x54433a, s * 0.37 + e * 0.225, 0.8, 0.28, 0.07, 0.2, 0.46);
      pb.box(0x54433a, s * 0.37 + e * 0.215, seatTop - 0.02, 0.575, 0.07, 0.44, 0.13, { rx: 0.18 });
      pb.cyl(0xb7bec4, s * 0.37 + e * 0.06, seatTop + 0.24, 0.65, 0.007, 0.007, 0.1, 8, { rx: 0.18 });
    }
    pb.box(0xd8b25a, s * 0.37, seatTop, 0.533, 0.012, 0.46, 0.012, { rx: 0.18 });
    pb.box(0x191a1d, s * 0.37 + s * 0.05, seatTop - 0.02, 0.527, 0.04, 0.5, 0.008, { rx: 0.18, rz: s * 0.55 });
  }
  // Three-spoke wheel on its column, cowled dials, centre screen, console and lever
  const wz = g.cowl + 0.52;
  const wy = g.cowlY + 0.07;
  pb.add(new THREE.TorusGeometry(0.16, 0.0155, 12, 40), 0x0f1012, SEAT_X, wy, wz, { rx: 0.35 });
  pb.cyl(0x1a1c20, SEAT_X, wy, wz, 0.045, 0.045, 0.03, 20, { rx: Math.PI / 2 + 0.35 });
  for (const a of [0, Math.PI, -Math.PI / 2]) pb.box(0x8b9299, SEAT_X + Math.cos(a) * 0.095, wy + Math.sin(a) * 0.09, wz - Math.sin(a) * 0.033, 0.11, 0.022, 0.01, { rx: 0.35, rz: a });
  pb.cyl(0x15171a, SEAT_X, wy - 0.045, wz - 0.13, 0.026, 0.03, 0.24, 12, { rx: Math.PI / 2 + 0.35 });
  pb.box(0x15120f, SEAT_X, g.cowlY + 0.085, g.cowl + 0.3, 0.42, 0.07, 0.2);
  for (const o of [-0.09, 0.09]) {
    pb.cyl(0x0a0b0d, SEAT_X + o, g.cowlY + 0.085, g.cowl + 0.402, 0.055, 0.055, 0.006, 24, { rx: Math.PI / 2 });
    pb.box(0xff6a3a, SEAT_X + o + 0.014, g.cowlY + 0.095, g.cowl + 0.407, 0.004, 0.045, 0.003, { rz: -0.7 });
  }
  pb.box(0x0b1a22, 0.04, g.cowlY + 0.02, g.cowl + 0.453, 0.24, 0.12, 0.006);
  for (const o of [-0.56, -0.2, 0.3, 0.56]) pb.box(0x0a0a0b, o, g.cowlY + 0.028, g.cowl + 0.452, 0.09, 0.035, 0.005);
  pb.box(0x1d1816, 0, 0.78, 0.12, 0.16, 0.16, 0.9);
  pb.cyl(0xb7bec4, 0, 0.92, -0.02, 0.008, 0.008, 0.14, 10, { rx: -0.2 });
  pb.sphere(0x15171a, 0, 0.995, -0.035, 0.024, 1, 1, 1, 12);
  pb.box(trim, 0, g.roofY - 0.085, g.roofF - 0.01, 0.24, 0.06, 0.02, { rx: 0.2 });
  if (!sport && !exotic) {
    pb.box(0x6b5648, 0, 0.78, 1.0, 1.24, 0.16, 0.34);
    pb.box(0x5a473b, 0, 0.98, 1.17, 1.24, 0.36, 0.1, { rx: 0.2 });
  }

  const lens = new PartBuilder();
  /** Recessed lamp: dark deep-sided housing round the glowing reflector, a clear cover on top. `z` is the reflector face. */
  const housing = (x: number, y: number, z: number, w: number, h: number, out: 1 | -1): void => {
    const deep = 0.032;
    const t = 0.013;
    const zc = z + out * (deep / 2 - 0.008);
    for (const e of [-1, 1]) {
      pb.box(0x0b0c0e, x, y + e * (h / 2 + t / 2), zc, w + t * 2, t, deep + 0.016);
      pb.box(0x0b0c0e, x + e * (w / 2 + t / 2), y, zc, t, h, deep + 0.016);
    }
    lens.box(0xffffff, x, y, z + out * deep, w, h, 0.004);
  };
  /** Twin projector rings and fluting over a rectangular headlamp. */
  const projectors = (x: number, y: number, z: number, w: number, h: number): void => {
    housing(x, y, z, w, h, -1);
    for (const e of [-1, 1]) {
      bright.add(new THREE.TorusGeometry(h * 0.36, 0.0085, 8, 28), 0xe6eaed, x + e * w * 0.23, y, z - 0.009);
      bright.add(new THREE.TorusGeometry(h * 0.2, 0.004, 6, 22), 0xe6eaed, x + e * w * 0.23, y, z - 0.004);
    }
    pb.box(0x15171a, x, y, z - 0.006, 0.012, h, 0.014);
  };
  /** Ribbed tail lamp: fine dark bars break the red into cells. */
  const cells = (x: number, y: number, z: number, w: number, h: number): void => {
    housing(x, y, z, w, h, 1);
    const across = w > h;
    const n = Math.max(2, Math.round(Math.max(w, h) / 0.05));
    for (let i = 1; i < n; i++) {
      const o = (i / n - 0.5) * (across ? w : h);
      pb.box(0x2a0306, x + (across ? o : 0), y + (across ? 0 : o), z + 0.004, across ? 0.004 : w, across ? h : 0.004, 0.01);
    }
  };

  const head = new PartBuilder();
  const tail = new PartBuilder();
  for (const s of [-1, 1]) {
    if (sedan) for (const o of [0.6, 0.82]) {
      // Sealed beams: bulb shield and fluted glass behind a deep chrome bezel
      head.cyl(0xffffff, s * o, 0.67, -2.3, 0.088, 0.088, 0.06, 32, { rx: Math.PI / 2 });
      bright.sphere(chrome, s * o, 0.67, -2.334, 0.024, 1, 1, 0.6, 14);
      bright.add(new THREE.TorusGeometry(0.1, 0.012, 10, 36), chrome, s * o, 0.67, -2.352);
      for (let i = -2; i <= 2; i++) pb.box(0x8d9298, s * o + i * 0.028, 0.67, -2.333, 0.0025, 0.15 - Math.abs(i) * 0.024, 0.004);
      lens.cyl(0xffffff, s * o, 0.67, -2.356, 0.092, 0.092, 0.005, 32, { rx: Math.PI / 2 });
    }
    else if (exotic) {
      // Slim blades raked back over the wings
      head.box(0xffffff, s * 0.68, 0.675, -2.13, 0.4, 0.035, 0.07, { ry: -s * 0.4, rx: 0.7 });
      head.box(0xffffff, s * 0.84, 0.56, -2.24, 0.05, 0.2, 0.05, { rx: 0.5 });
    } else if (traffic) {
      const y = style === 'suv' ? 0.82 : 0.68;
      const h = style === 'saloon' ? 0.11 : 0.16;
      const z = style === 'hatch' ? -2.17 : -2.29;
      head.box(0xffffff, s * 0.76, y, z, 0.32, h, 0.08);
      projectors(s * 0.76, y, z - 0.04, 0.32, h);
    } else {
      head.box(0xffffff, s * 0.76, 0.64, -2.315, 0.3, 0.14, 0.06);
      projectors(s * 0.76, 0.64, -2.345, 0.3, 0.14);
      head.box(0xffffff, s * 0.7, 0.4, -2.365, 0.16, 0.06, 0.02);
    }
    if (exotic) tail.box(0xffffff, s * 0.47, 0.8, 2.34, 0.9, 0.035, 0.05);
    else {
      const lamps: Array<[x: number, y: number, z: number, w: number, h: number]> =
        style === 'hatch' || style === 'suv' ? [[0.83, style === 'suv' ? 1.0 : 0.92, style === 'suv' ? 2.25 : 2.1, 0.16, 0.34]]
        : sport ? [0, 1, 2].map((i) => [0.42 + i * 0.17, 0.75, 2.3, 0.13, 0.14])
        : [sedan ? [0.8, 0.72, 2.265, 0.2, 0.24] : [0.74, 0.78, 2.32, 0.36, 0.15]];
      for (const [x, y, z, w, h] of lamps) {
        tail.box(0xffffff, s * x, y, z, w, h, 0.05);
        cells(s * x, y, z + 0.025, w, h);
      }
    }
  }

  // Driver door, hinge at the local origin, skin facing -X
  const door = new PartBuilder();
  const doorY = 0.62;
  const mid = DOOR_LENGTH / 2;
  const doorPaint = police ? 0xf1f3f5 : paint;
  door.box(doorPaint, -0.012, doorY, mid, 0.05, 0.6, DOOR_LENGTH - 0.016);
  door.box(0x2a2320, 0.022, doorY, mid, 0.02, 0.52, DOOR_LENGTH - 0.1);
  door.box(0x5a4a40, 0.045, doorY + 0.12, mid + 0.05, 0.05, 0.07, 0.5);
  door.box(chrome, -0.045, 0.8, DOOR_LENGTH - 0.16, 0.02, 0.03, 0.15);
  // Window frame leans inboard with the greenhouse
  const inset = W / 2 - g.w / 2;
  const frameH = g.roofY - g.cowlY - 0.04;
  for (const z of [0.42, DOOR_LENGTH - 0.12]) door.box(roofColor, inset - 0.02, g.cowlY + frameH / 2, z, 0.03, frameH, 0.035);
  door.box(roofColor, inset - 0.02, g.cowlY + frameH, (0.42 + DOOR_LENGTH - 0.12) / 2, 0.03, 0.03, DOOR_LENGTH - 0.51);
  door.box(doorPaint, inset / 2 - 0.02, g.cowlY - 0.045, mid, inset + 0.02, 0.03, DOOR_LENGTH - 0.05);

  const out: VehicleGeometry = {
    body: null as unknown as THREE.BufferGeometry,
    door: null as unknown as THREE.BufferGeometry,
    chrome: null as unknown as THREE.BufferGeometry,
    glass: glass.build(),
    head: head.build(),
    tail: tail.build(),
    lens: null as unknown as THREE.BufferGeometry,
    plates: buildPlates(style)
  };
  if (sedan) {
    // Sun-baked paint: primer accents on a fender and boot lid, rub strips, one lost hubcap elsewhere
    const primer = 0x8d8b86;
    const rust = 0x8a5334;
    pb.box(primer, W / 2 + 0.002, 0.68, -1.86, 0.012, 0.26, 0.5);
    pb.box(primer, -W / 2 - 0.002, 0.7, 1.96, 0.012, 0.22, 0.36);
    pb.box(primer, 0.36, 0.962, -1.24, 0.72, 0.012, 0.5, { rx: 0.07 });
    pb.box(rust, W / 2 + 0.004, 0.33, -0.78, 0.012, 0.06, 0.3);
    pb.box(rust, -W / 2 - 0.004, 0.34, 0.8, 0.012, 0.07, 0.24);
    for (const s of [-1, 1]) pb.box(0x4a4238, s * (W / 2 + 0.004), 0.6, 1.0, 0.014, 0.045, 0.72);
    pb.box(0x4a4238, W / 2 + 0.004, 0.6, 0, 0.014, 0.045, 1.2);
    door.box(0x4a4238, -0.04, 0.6, mid, 0.014, 0.045, DOOR_LENGTH - 0.04);
    bright.cyl(0x6f7275, -0.52, 0.28, 2.32, 0.035, 0.035, 0.16, 10, { rx: Math.PI / 2 });
    pb.cyl(0x15181d, 0.66, 1.16, -0.98, 0.006, 0.01, 0.52, 6, { rz: -0.1 });
  }
  if (sport) {
    // Cream racing stripe over bonnet, roof and boot
    for (const s of [-1, 1]) {
      pb.add(extrudeProfile(stripeShape(style, 1, 5), 0.24), CREAM, s * 0.2, 0, 0);
      pb.add(extrudeProfile(stripeShape(style, 5, 9), 0.24), CREAM, s * 0.2, 0, 0);
      pb.box(CREAM, s * 0.2, g.roofY + 0.05, (g.roofF + g.roofR) / 2, 0.24, 0.012, g.roofR - g.roofF - 0.12);
      bright.cyl(0xdfe5ea, s * 0.6, 0.29, 2.34, 0.055, 0.055, 0.2, 18, { rx: Math.PI / 2 });
      pb.cyl(0x08090a, s * 0.6, 0.29, 2.443, 0.042, 0.042, 0.004, 16, { rx: Math.PI / 2 });
    }
    pb.box(CREAM, W / 2 + 0.003, 0.36, 0, 0.012, 0.05, 1.9);
    pb.box(CREAM, -W / 2 - 0.003, 0.36, 0.78, 0.012, 0.05, 0.3);
    door.box(CREAM, -0.04, 0.38, mid, 0.012, 0.05, DOOR_LENGTH - 0.03);
    if (!wide) {
      // Ducktail lip only; the tall wing belongs to the turbo car
      pb.box(paint, 0, 1.02, 2.12, W - 0.22, 0.05, 0.2, { rx: -0.28 });
    }
  }
  if (wide) {
    const carbon = 0x15181d;
    for (const s of [-1, 1]) for (const axle of [FRONT_AXLE, REAR_AXLE]) {
      pb.add(extrudeProfile(archShape(axle, 0.42, 0.56), 0.2, 0.03), paint, s * (W / 2 + 0.03), 0, 0);
      for (let i = 0; i < 5; i++) {
        const a = 0.45 + i * 0.56;
        pb.cyl(carbon, s * (W / 2 + 0.132), WHEEL_R + Math.sin(a) * 0.49, axle + Math.cos(a) * 0.49, 0.016, 0.016, 0.012, 6, { rz: Math.PI / 2 });
      }
    }
    // Bonnet scoop, splitter, diffuser
    pb.box(paint, 0, 0.955, -1.3, 0.62, 0.14, 0.66, { rx: 0.09 });
    pb.box(0x050607, 0, 0.965, -1.645, 0.5, 0.1, 0.03);
    pb.box(CREAM, 0, 1.03, -1.27, 0.14, 0.012, 0.6, { rx: 0.09 });
    pb.box(carbon, 0, 0.26, -2.4, W, 0.035, 0.34);
    for (let i = 0; i < 5; i++) pb.box(carbon, (i - 2) * 0.2, 0.28, 2.36, 0.02, 0.14, 0.24);
    // Rear wing
    pb.box(carbon, 0, 1.42, 2.14, 1.94, 0.045, 0.42, { rx: 0.13 });
    pb.box(CREAM, 0, 1.455, 2.31, 1.92, 0.02, 0.05);
    for (const s of [-1, 1]) {
      pb.box(carbon, s * 0.6, 1.2, 2.1, 0.05, 0.46, 0.2);
      pb.box(CRIMSON, s * 0.985, 1.4, 2.14, 0.035, 0.24, 0.5);
      bright.cyl(0xc9d1d8, s * 0.5, 0.33, 2.42, 0.105, 0.105, 0.28, 18, { rx: Math.PI / 2 });
    }
    const glow = new PartBuilder();
    for (const s of [-1, 1]) glow.cyl(0xffffff, s * 0.5, 0.33, 2.555, 0.082, 0.082, 0.02, 18, { rx: Math.PI / 2 });
    out.exhaustGlow = glow.build();
  }
  if (traffic) {
    pb.box(trim, 0, 0.3, 0, W + 0.02, 0.1, 1.86);
    for (const s of [-1, 1]) {
      bright.cyl(chrome, s * 0.6, 0.29, 2.24, 0.045, 0.045, 0.16, 12, { rx: Math.PI / 2 });
      if (style === 'suv') bright.box(chrome, s * 0.66, g.roofY + 0.09, 0.7, 0.04, 0.04, 1.8);
    }
    if (style === 'suv') for (const z of [0.1, 1.2]) bright.box(chrome, 0, g.roofY + 0.09, z, 1.32, 0.03, 0.05);
    if (style === 'hatch') pb.box(0xffffff, 0, g.roofY + 0.02, g.roofR + 0.16, g.w - 0.1, 0.04, 0.26, { rx: 0.12 });
  }
  if (exotic) {
    const carbon = 0x15181d;
    const glow = new PartBuilder();
    for (const s of [-1, 1]) {
      // Muscular haunches over both axles
      for (const axle of [FRONT_AXLE, REAR_AXLE]) pb.add(extrudeProfile(archShape(axle, 0.42, axle > 0 ? 0.6 : 0.54), 0.24, 0.04), paint, s * (W / 2 + 0.02), 0, 0);
      pb.box(carbon, s * (W / 2 + 0.03), 0.2, 0, 0.2, 0.06, 1.9);
      // Side intakes ahead of the rear wheel, dive planes, bonnet vents
      pb.box(0x050607, s * (W / 2 + 0.004), 0.62, 0.82, 0.02, 0.24, 0.26, { rx: 0.35 });
      pb.box(carbon, s * (W / 2 + 0.03), 0.62, 0.7, 0.05, 0.32, 0.03, { rx: 0.35 });
      pb.box(carbon, s * 0.88, 0.42, -2.34, 0.26, 0.02, 0.24, { rz: s * 0.3 });
      pb.box(0x050607, s * 0.4, 0.862, -1.3, 0.26, 0.02, 0.4, { ry: s * 0.2 });
      pb.box(0x050607, s * 0.55, 0.42, -2.37, 0.5, 0.15, 0.1);
      // Swan-neck stanchions carry the wing from above
      pb.box(carbon, s * 0.52, 1.26, 2.06, 0.035, 0.6, 0.16, { rx: -0.2 });
      pb.box(paint, s * 1.0, 1.52, 2.2, 0.03, 0.26, 0.56);
      glow.box(0xffffff, s * (W / 2 - 0.02), 0.155, 0, 0.05, 0.03, 1.86);
    }
    pb.box(carbon, 0, 1.54, 2.2, 2.0, 0.07, 0.46, { rx: 0.2 });
    pb.box(0xff2fb4, 0, 1.54, 2.42, 1.98, 0.035, 0.03);
    pb.box(carbon, 0, 0.275, -2.3, W + 0.04, 0.045, 0.36);
    pb.box(carbon, 0, 0.34, 2.3, W - 0.3, 0.26, 0.16);
    for (let i = 0; i < 7; i++) pb.box(0x050607, (i - 3) * 0.22, 0.26, 2.4, 0.02, 0.18, 0.26);
    // Louvred engine cover and roof scoop
    for (let i = 0; i < 5; i++) pb.box(carbon, 0, 1.15 - i * 0.045, 0.74 + i * 0.2, 1.06, 0.02, 0.16, { rx: 0.05 });
    pb.box(carbon, 0, 1.27, 0.3, 0.34, 0.1, 0.5, { rx: 0.06 });
    for (const x of [-0.11, 0.11]) {
      bright.cyl(0xc9d1d8, x, 0.56, 2.4, 0.075, 0.075, 0.18, 18, { rx: Math.PI / 2 });
      glow.cyl(0xffffff, x, 0.56, 2.485, 0.056, 0.056, 0.02, 16, { rx: Math.PI / 2 });
    }
    glow.box(0xffffff, 0, 0.155, -2.2, 1.5, 0.03, 0.04);
    glow.box(0xffffff, 0, 0.155, 2.2, 1.5, 0.03, 0.04);
    out.exhaustGlow = glow.build();
  }
  if (police) {
    // White doors with shield, push bar, light-bar base
    for (const s of [-1, 1]) {
      if (s > 0) {
        pb.box(0xf1f3f5, s * (W / 2 + 0.002), 0.64, 0.02, 0.014, 0.58, 1.82);
        pb.box(0x1d4ed8, s * (W / 2 + 0.01), 0.58, 0.02, 0.01, 0.09, 1.82);
        pb.cyl(0xffcf4a, s * (W / 2 + 0.01), 0.72, -0.28, 0.13, 0.13, 0.016, 6, { rz: Math.PI / 2 });
      } else {
        pb.box(0xf1f3f5, s * (W / 2 + 0.002), 0.64, 0.78, 0.014, 0.58, 0.3);
        pb.box(0x1d4ed8, s * (W / 2 + 0.01), 0.58, 0.78, 0.01, 0.09, 0.3);
      }
      pb.box(0x24282d, s * 0.42, 0.62, -2.46, 0.07, 0.5, 0.07);
    }
    door.box(0x1d4ed8, -0.04, 0.58, mid, 0.012, 0.09, DOOR_LENGTH - 0.02);
    door.cyl(0xffcf4a, -0.042, 0.74, 0.36, 0.13, 0.13, 0.016, 6, { rz: Math.PI / 2 });
    for (const y of [0.5, 0.78]) pb.box(0x24282d, 0, y, -2.48, 1.1, 0.06, 0.06);
    pb.box(0xf1f3f5, 0, 0.965, -1.5, 1.3, 0.012, 1.0, { rx: 0.075 });
    pb.box(0x1b1e22, 0, g.roofY + 0.09, 0.3, 1.3, 0.06, 0.34);
    pb.box(0xdfe5ea, 0, g.roofY + 0.16, 0.3, 0.2, 0.1, 0.28);
    for (const [key, s] of [['barRed', -1], ['barBlue', 1]] as const) {
      const bar = new PartBuilder();
      bar.box(0xffffff, s * 0.37, g.roofY + 0.17, 0.3, 0.5, 0.13, 0.29);
      out[key] = bar.build();
    }
  }
  out.body = pb.build();
  out.chrome = bright.build();
  out.door = door.build();
  // The supercar's lamps are bare light blades: a sliver under each keeps the draw non-empty
  if (lens.isEmpty) for (const s of [-1, 1]) lens.box(0xffffff, s * 0.68, 0.655, -2.15, 0.38, 0.004, 0.06, { ry: -s * 0.4, rx: 0.7 });
  out.lens = lens.build();
  return out;
}

/** Reinforced chassis upgrade: matte steel bull bar and armoured side skirts. */
function buildArmorKit(): THREE.BufferGeometry {
  const pb = new PartBuilder();
  const steel = 0x1a1c1f;
  const edge = 0x34383d;
  const rz = Math.PI / 2;
  for (const s of [-1, 1]) {
    pb.box(steel, s * 0.46, 0.56, -2.5, 0.09, 0.66, 0.1);
    pb.box(steel, s * 0.46, 0.4, -2.38, 0.09, 0.12, 0.26);
    pb.cyl(steel, s * 0.72, 0.64, -2.47, 0.04, 0.04, 0.56, 10, { rz, ry: s * 0.18 });
    pb.cyl(steel, s * 0.97, 0.56, -2.4, 0.04, 0.04, 0.3, 10);
    // Skirts with bolt heads and tread plate
    pb.box(steel, s * (CAR_WIDTH / 2 + 0.05), 0.24, -0.02, 0.17, 0.17, 1.86);
    pb.box(edge, s * (CAR_WIDTH / 2 + 0.06), 0.335, -0.02, 0.17, 0.02, 1.82);
    pb.cyl(edge, s * (CAR_WIDTH / 2 + 0.15), 0.2, -0.02, 0.035, 0.035, 1.8, 10, { rx: rz });
    for (let i = 0; i < 6; i++) pb.cyl(0x8c979f, s * (CAR_WIDTH / 2 + 0.137), 0.27, -0.8 + i * 0.31, 0.018, 0.018, 0.012, 6, { rz });
  }
  for (const y of [0.42, 0.66, 0.88]) pb.cyl(steel, 0, y, -2.52, 0.042, 0.042, y === 0.88 ? 0.98 : 1.9, 12, { rz });
  pb.box(edge, 0, 0.3, -2.5, 1.5, 0.12, 0.06, { rx: 0.3 });
  for (const s of [-1, 1]) pb.cyl(0xf4e9c4, s * 0.24, 0.8, -2.57, 0.065, 0.05, 0.06, 14, { rx: -rz });
  return pb.build();
}

const SPORT_TIRE_W = 0.33;
const SPOKE_R = 0.262;

/** Tyre with bulged sidewalls, rounded shoulders and three tread grooves, bored for a rim of radius `bore`. */
function tyre(pb: PartBuilder, width: number, bore: number): void {
  const h = width / 2;
  const side: Array<[number, number]> = [[bore, -h + 0.014], [bore + 0.012, -h + 0.002], [bore + 0.04, -h - 0.004], [WHEEL_R - 0.024, -h + 0.004], [WHEEL_R - 0.007, -h + 0.018], [WHEEL_R, -h + 0.04]];
  const tread: Array<[number, number]> = [-0.24, 0, 0.24].flatMap((k): Array<[number, number]> => {
    const y = k * width;
    return [[WHEEL_R, y - 0.009], [WHEEL_R - 0.01, y - 0.006], [WHEEL_R - 0.01, y + 0.006], [WHEEL_R, y + 0.009]];
  });
  const profile = [...side, ...tread, ...side.map(([r, y]): [number, number] => [r, -y]).reverse()].map(([r, y]) => new THREE.Vector2(r, y));
  pb.add(new THREE.LatheGeometry(profile, 48), 0x101113, 0, 0, 0, { rz: Math.PI / 2 });
  // Raised sidewall band
  for (const s of [-1, 1]) pb.add(new THREE.TorusGeometry(bore + 0.05, 0.0028, 5, 48), 0x1d1f22, s * (h + 0.003), 0, 0, { ry: Math.PI / 2 });
}

/** Pressed-steel wheel with a dog-dish cap, vent slots and exposed nuts. */
function buildSteelWheel(): THREE.BufferGeometry {
  const pb = new PartBuilder();
  const rz = Math.PI / 2;
  tyre(pb, 0.25, 0.236);
  pb.cyl(0x6d6f70, 0, 0, 0, 0.237, 0.237, 0.222, 40, { rz });
  for (const s of [-1, 1]) pb.add(new THREE.TorusGeometry(0.228, 0.011, 8, 44), 0x9a9c9a, s * 0.112, 0, 0, { ry: rz });
  pb.cyl(0x7d7f7f, 0, 0, 0, 0.16, 0.19, 0.236, 36, { rz });
  pb.cyl(0x8f918f, 0, 0, 0, 0.088, 0.088, 0.262, 32, { rz });
  pb.sphere(0xa4a6a4, 0, 0, 0, 0.088, 1.62, 0.96, 0.96, 24);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    pb.cyl(0x141518, 0, Math.cos(a) * 0.205, Math.sin(a) * 0.205, 0.015, 0.015, 0.2245, 10, { rz });
    if (i % 2) pb.cyl(0x55585a, 0, Math.cos(a) * 0.122, Math.sin(a) * 0.122, 0.0125, 0.0125, 0.25, 6, { rz });
  }
  return pb.build();
}

/** Open-spoke alloy with a drilled rotor behind it, so disc and caliper show through. `sport` is the wide gold-lipped racing version. */
function buildAlloyWheel(kind: 'alloy' | 'sport'): THREE.BufferGeometry {
  const sport = kind === 'sport';
  const pb = new PartBuilder();
  const rz = Math.PI / 2;
  const width = sport ? SPORT_TIRE_W : 0.25;
  const h = width / 2;
  const metal = sport ? 0xe6ebee : 0xd4dadf;
  const accent = sport ? GOLD : 0xc3cacf;
  tyre(pb, width, SPOKE_R);
  // Barrel seen from inside, so its winding is flipped
  const barrel = new THREE.CylinderGeometry(SPOKE_R, SPOKE_R, width - 0.02, 40, 1, true);
  barrel.scale(-1, 1, 1);
  const idx = barrel.getIndex();
  if (idx) for (let i = 0; i < idx.count; i += 3) {
    const a = idx.getX(i);
    idx.setX(i, idx.getX(i + 1));
    idx.setX(i + 1, a);
  }
  pb.add(barrel, 0x4a4f55, 0, 0, 0, { rz });
  // Ventilated rotor: two faces with an air gap, drilled swirls, a dark bell in the middle
  for (const s of [-1, 1]) pb.cyl(0x9aa3aa, s * 0.011, 0, 0, 0.178, 0.178, 0.009, 44, { rz });
  pb.cyl(0x3a3f45, 0, 0, 0, 0.17, 0.17, 0.014, 32, { rz });
  pb.cyl(0x4d535a, 0, 0, 0, 0.082, 0.082, 0.05, 28, { rz });
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const r = 0.108 + (i % 3) * 0.024;
    pb.cyl(0x15171a, 0, Math.cos(a) * r, Math.sin(a) * r, 0.0055, 0.0055, 0.0325, 6, { rz });
  }
  for (const s of [-1, 1]) {
    pb.add(new THREE.TorusGeometry(0.255, 0.013, 10, 48), accent, s * (h - 0.012), 0, 0, { ry: rz });
    for (let i = 0; i < 10; i++) {
      const a = (Math.floor(i / 2) / 5) * Math.PI * 2 + (i % 2 ? 0.17 : -0.17) * (sport ? 1 : 0.62);
      pb.box(metal, s * (h - 0.03), Math.cos(a) * 0.145, Math.sin(a) * 0.145, 0.03, 0.22, sport ? 0.022 : 0.03, { rx: a });
      pb.box(accent, s * (h - 0.0135), Math.cos(a) * 0.145, Math.sin(a) * 0.145, 0.004, 0.2, 0.007, { rx: a });
    }
    pb.cyl(0x23272c, s * (h - 0.03), 0, 0, 0.055, 0.06, 0.05, 24, { rz });
    pb.cyl(accent, s * (h - 0.003), 0, 0, 0.026, 0.026, 0.01, 20, { rz });
    for (let i = 0; i < 5; i++) {
      const a = ((i + 0.5) / 5) * Math.PI * 2;
      pb.cyl(0xb9c1c8, s * (h - 0.006), Math.cos(a) * 0.041, Math.sin(a) * 0.041, 0.0062, 0.0062, 0.014, 6, { rz });
    }
  }
  return pb.build();
}

/** Six-pot caliper wrapped over the rotor's edge. */
function buildCaliper(sport: boolean): THREE.BufferGeometry {
  const pb = new PartBuilder();
  const cast = sport ? CRIMSON : 0x6a7077;
  for (let i = -2; i <= 2; i++) {
    const a = i * 0.22;
    pb.box(cast, 0, Math.sin(a) * 0.185, Math.cos(a) * 0.185, 0.15, 0.05, 0.07, { rx: -a });
  }
  for (const s of [-1, 1]) {
    for (let i = -1; i <= 1; i++) pb.cyl(sport ? 0x8f0e18 : 0x565c63, s * 0.079, Math.sin(i * 0.28) * 0.182, Math.cos(i * 0.28) * 0.182, 0.016, 0.018, 0.012, 14, { rz: Math.PI / 2 });
    pb.box(sport ? GOLD : 0x9aa1a8, s * 0.0765, 0, 0.206, 0.005, 0.1, 0.012);
  }
  pb.cyl(0x15171a, 0, -0.105, 0.165, 0.007, 0.007, 0.1, 8, { rz: 1.1 });
  return pb.build();
}

/** Torso-up occupant built from the same rig parts as the walking character. */
class DriverBust {
  readonly root = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly mask: THREE.Mesh[] = [];
  private readonly hair: THREE.Mesh[] = [];

  /** `look` is null for the player. */
  constructor(kit: EntityKit, look: HumanLook | null) {
    const hero = look ? null : kit.hero();
    const parts = hero ?? plainParts(kit.human(look!), kit.lib.painted(0.78, 0));
    this.root.scale.setScalar(0.9);
    dress(this.root, parts.torso);
    this.root.add(this.head);
    this.head.position.y = 0.55;
    dress(this.head, parts.head);
    if (hero) {
      this.mask = dress(this.head, hero.mask);
      this.hair = dress(this.head, hero.hair);
    }
    for (const [i, s] of [-1, 1].entries()) {
      const shoulder = new THREE.Group();
      shoulder.position.set(s * (parts.shoulder - 0.012), SHOULDER_Y - 0.02, 0);
      shoulder.rotation.set(1.42, 0, -s * 0.16);
      const elbow = new THREE.Group();
      elbow.position.y = -UPPER_ARM;
      elbow.rotation.x = 0.3;
      dress(elbow, parts.foreArm[i]);
      dress(shoulder, parts.upperArm[i]);
      shoulder.add(elbow);
      this.root.add(shoulder);
    }
  }

  update(steer: number, masked: boolean, dt: number): void {
    this.head.rotation.y = damp(this.head.rotation.y, -steer * 0.9, 8, dt);
    this.root.rotation.z = damp(this.root.rotation.z, steer * 0.12, 6, dt);
    for (const m of this.mask) m.visible = masked;
    for (const m of this.hair) m.visible = !masked;
  }
}

const BODY_PARTS = ['body', 'chrome', 'glass', 'head', 'tail', 'door', 'lens', 'plates'] as const;

class CarView implements RoadVehicle {
  readonly root = new THREE.Group();
  private readonly chassis = new THREE.Group();
  private readonly door = new THREE.Group();
  private readonly parts: Record<(typeof BODY_PARTS)[number], THREE.Mesh>;
  private readonly armor: THREE.Mesh;
  private readonly wheels: THREE.Mesh[] = [];
  private readonly calipers: THREE.Mesh[] = [];
  private readonly pivots: THREE.Group[] = [];
  private readonly steer: THREE.Group[] = [];
  private readonly tailMat: THREE.MeshStandardMaterial;
  private readonly headMat: THREE.MeshStandardMaterial;
  private readonly redMat?: THREE.MeshStandardMaterial;
  private readonly blueMat?: THREE.MeshStandardMaterial;
  private readonly exhaust: THREE.Mesh;
  private readonly glowMat: THREE.MeshStandardMaterial;
  private readonly drivers: { player: DriverBust | null; officer: DriverBust | null } = { player: null, officer: null };
  private readonly beam: THREE.Mesh;
  private readonly underglow: THREE.Mesh;
  private readonly casters: THREE.Mesh[] = [];
  private casting = true;
  private style: CarStyle;
  private build = '';
  private spin = 0;
  private lastSpeed = 0;
  private brake = 0;
  private pitch = 0;
  private roll = 0;
  private swing = 0;
  private groundY: number | null = null;
  readonly phase = Math.random();

  constructor(v: VehicleState, private readonly kit: EntityKit) {
    this.style = styleOf(v);
    const geo = kit.vehicle(this.style);
    const paint = kit.lib.carPaint();
    const add = (g: THREE.BufferGeometry, m: THREE.Material, cast = true, parent: THREE.Object3D = this.chassis): THREE.Mesh => {
      const mesh = new THREE.Mesh(g, m);
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      if (cast) this.casters.push(mesh);
      parent.add(mesh);
      return mesh;
    };
    this.root.add(this.chassis);
    this.door.position.set(-CAR_WIDTH / 2 - 0.018, 0, DOOR_FRONT);
    this.chassis.add(this.door);
    this.tailMat = new THREE.MeshStandardMaterial({ color: 0x4a0508, emissive: 0xff0014, emissiveIntensity: 0.5, roughness: 0.2 });
    this.headMat = new THREE.MeshStandardMaterial({ color: 0xf4f1e6, emissive: 0xffecc4, emissiveIntensity: 0.6, roughness: 0.12 });
    // Tinted enough to mirror the skyline, clear enough to read who is driving
    const glassMat = kit.lib.glass(0x1a2c34, 0.34, 0.85);
    this.parts = {
      body: add(geo.body, paint),
      chrome: add(geo.chrome, kit.lib.chrome()),
      glass: add(geo.glass, glassMat, false),
      head: add(geo.head, this.headMat, false),
      tail: add(geo.tail, this.tailMat, false),
      door: add(geo.door, paint, true, this.door),
      lens: add(geo.lens, kit.lib.glass(0xffffff, 0.08, 1.1), false),
      plates: add(geo.plates, plateMaterial(kit.lib, v.id, v.kind === 'police'), false)
    };
    this.root.add(kit.contact('chassis', 2.95, 5.7, 0.92));
    this.parts.glass.renderOrder = 2;
    if (geo.barRed && geo.barBlue) {
      this.redMat = new THREE.MeshStandardMaterial({ color: 0x5c0a10, emissive: 0xff0020, emissiveIntensity: 0.2, roughness: 0.2 });
      this.blueMat = new THREE.MeshStandardMaterial({ color: 0x0a1c5c, emissive: 0x1c50ff, emissiveIntensity: 0.2, roughness: 0.2 });
      add(geo.barRed, this.redMat, false);
      add(geo.barBlue, this.blueMat, false);
    }
    this.glowMat = new THREE.MeshStandardMaterial({ color: 0x331100, emissive: 0xff7a22, emissiveIntensity: 2 });
    this.exhaust = add(kit.vehicle('widebody').exhaustGlow as THREE.BufferGeometry, this.glowMat, false);
    this.armor = add(kit.geo('armor-kit', buildArmorKit), kit.lib.painted(0.82, 0.3));
    for (const [x, z] of [[-1, FRONT_AXLE], [1, FRONT_AXLE], [-1, REAR_AXLE], [1, REAR_AXLE]]) {
      const pivot = new THREE.Group();
      pivot.position.set(x * 0.85, WHEEL_R, z);
      const wheel = new THREE.Mesh(kit.wheel('alloy'), kit.lib.wheel());
      wheel.castShadow = true;
      this.casters.push(wheel);
      const caliper = new THREE.Mesh(undefined, kit.lib.painted(0.35, 0.3));
      pivot.add(wheel, caliper);
      this.root.add(pivot);
      this.wheels.push(wheel);
      this.calipers.push(caliper);
      this.pivots.push(pivot);
      if (z === FRONT_AXLE) this.steer.push(pivot);
    }
    // Light spilled on the road: additive cards, so no car ever needs a real lamp
    const card = (key: string, w: number, d: number, z: number, m: THREE.Material): THREE.Mesh => {
      const mesh = new THREE.Mesh(kit.geo(key, () => new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(0, 0.07, z)), m);
      mesh.renderOrder = 2;
      this.root.add(mesh);
      return mesh;
    };
    this.beam = card('headlight-pool', 6.4, 15, -8.6, kit.lib.streetPool(0xffe6bc, 0.42));
    this.underglow = card('underglow-pool', 4.8, 7.6, 0, kit.lib.material('underglow', () => kit.lib.nightGlow(kit.lib.lightPool(UNDERGLOW, 0.001).clone(), 0.3, 0.95)));
    this.fit(v.tuning, v.colorHex);
  }

  /** Swaps shared geometry whenever the garage changes this car's build. */
  private fit(tuning: CarTuningState, colorHex: number | undefined): void {
    const build = `${this.style}:${tuning.hasChassis}:${tuning.hasTires}`;
    if (build === this.build) return;
    this.build = build;
    const geo = this.kit.vehicle(this.style);
    for (const key of BODY_PARTS) this.parts[key].geometry = geo[key];
    // The starter beater stays sun-faded and dull; everything above it wears real lacquer
    const { lib } = this.kit;
    const sedan = this.style === 'sedan';
    const finish = isTraffic(this.style) ? lib.trafficPaint(colorHex ?? 0xe2e8f0) : sedan ? lib.painted(0.74, 0.04) : this.style === 'police' ? lib.carPaint(0.4, 0.18) : lib.carPaint(0.32, 0.45);
    this.parts.chrome.material = lib.chrome(sedan ? 0.46 : 0.12);
    this.parts.body.material = this.parts.door.material = finish;
    this.exhaust.visible = geo.exhaustGlow !== undefined;
    if (geo.exhaustGlow) this.exhaust.geometry = geo.exhaustGlow;
    this.underglow.visible = this.style === 'super';
    this.armor.visible = tuning.hasChassis;
    const wheel = this.kit.wheel(tuning.hasTires || this.style === 'super' ? 'sport' : this.style === 'sedan' ? 'steel' : 'alloy');
    const track = 0.85 + (tuning.hasTires ? 0.02 : 0) + (this.style === 'widebody' || this.style === 'super' ? 0.1 : 0);
    this.wheels.forEach((w) => (w.geometry = wheel));
    // Pressed-steel wheels hide the brakes altogether
    const sport = tuning.hasTires || this.style === 'super';
    const caliper = this.kit.geo(`caliper:${sport}`, () => buildCaliper(sport));
    this.calipers.forEach((c) => {
      c.geometry = caliper;
      c.visible = sport || this.style !== 'sedan';
    });
    this.pivots.forEach((p) => (p.position.x = Math.sign(p.position.x) * track));
    // Seated height follows the roof line so nobody's head pokes through
    for (const d of [this.drivers.player, this.drivers.officer]) d?.root.position.set(SEAT_X, this.seatY(), 0.3);
  }

  private seatY(): number {
    return CABIN[this.style].roofY - 0.85;
  }

  private seat(slot: 'player' | 'officer', visible: boolean, v: VehicleState, p: PlayerState, dt: number): void {
    let bust = this.drivers[slot];
    if (!bust) {
      if (!visible) return;
      bust = new DriverBust(this.kit, slot === 'player' ? null : v.kind === 'civilian' ? CIV_LOOK(Math.floor(this.phase * 40)) : COP_LOOK(Math.floor(this.phase * 3)));
      bust.root.position.set(SEAT_X, this.seatY(), 0.3);
      this.drivers[slot] = bust;
      this.chassis.add(bust.root);
    }
    bust.root.visible = visible;
    if (visible) bust.update(v.steerAngle, p.isMasked, dt);
  }

  update(v: VehicleState, p: PlayerState, t: number, dt: number, night: number, distance: number): void {
    // Traffic across town is behind buildings and haze anyway
    this.root.visible = v.kind !== 'civilian' || distance < 190;
    if (!this.root.visible) return;
    const cast = distance < 70;
    if (cast !== this.casting) {
      this.casting = cast;
      for (const m of this.casters) m.castShadow = cast;
    }
    this.parts.lens.visible = this.parts.plates.visible = distance < 60;
    this.style = styleOf(v);
    this.fit(v.tuning, v.colorHex);
    const target = groundAt(v.pos.x, v.pos.z);
    this.groundY = this.groundY === null || Math.abs(this.groundY - target) > 1 ? target : damp(this.groundY, target, 14, dt);
    this.root.position.set(v.pos.x, v.pos.y + this.groundY, v.pos.z);
    this.root.rotation.y = v.yaw;

    // Ambient drivers are implied by the AI at the wheel; a car put away in the garage has nobody in it
    const occupied = v.occupantDriverId !== null || v.driver === 'ai';
    this.beam.visible = occupied && night > 0.05 && distance < 120;
    const accel = dt > 0 ? (v.speed - this.lastSpeed) / dt : 0;
    this.lastSpeed = v.speed;
    this.pitch = damp(this.pitch, THREE.MathUtils.clamp(accel * 0.0026, -0.045, 0.045), 7, dt);
    this.roll = damp(this.roll, THREE.MathUtils.clamp(v.steerAngle * v.speed * 0.0045, -0.06, 0.06), 7, dt);
    this.chassis.rotation.set(this.pitch, 0, this.roll);
    this.chassis.position.y = occupied ? Math.sin(t * 46) * 0.0025 : 0;

    this.spin = (this.spin - (v.speed / WHEEL_R) * dt) % (Math.PI * 2);
    for (const w of this.wheels) w.rotation.x = this.spin;
    // Contract steering is positive to the right, i.e. negative around +Y
    for (const s of this.steer) s.rotation.y = -v.steerAngle;

    this.swing = damp(this.swing, clamp01(v.doorOpenProgress), 20, dt);
    this.door.rotation.y = -1.1 * this.swing;

    const braking = occupied && (accel < -7 || v.drifting) && Math.abs(v.speed) > 0.6;
    this.brake = damp(this.brake, braking ? 1 : 0, 18, dt);
    this.tailMat.emissiveIntensity = (occupied ? 0.9 + night * 1.2 : 0.15) + this.brake * 3;
    this.headMat.emissiveIntensity = damp(this.headMat.emissiveIntensity, occupied ? (this.style === 'sedan' ? 1.9 : isTraffic(this.style) ? 0.9 : 3) + night * 5 : 0.35, 9, dt);
    if (this.redMat && this.blueMat) {
      const cycle = (t * 2.6 + this.phase) % 1;
      const strobe = (Math.sin(t * 52) > -0.3 ? 1 : 0.25) * (1 + night * 0.6);
      this.redMat.emissiveIntensity = v.sirenOn ? (cycle < 0.5 ? 4.6 * strobe : 0.15) : 0.25;
      this.blueMat.emissiveIntensity = v.sirenOn ? (cycle < 0.5 ? 0.15 : 8 * strobe) : 0.25;
    }
    if (this.style === 'super') {
      this.glowMat.emissive.setHex(v.boosting ? 0x4a7bff : UNDERGLOW);
      this.glowMat.emissiveIntensity = (v.boosting ? 5 : 2.4) + night * 2 + Math.sin(t * 2.4) * 0.3;
    } else if (this.exhaust.visible) {
      this.glowMat.emissiveIntensity = v.boosting ? 3.2 + Math.sin(t * 60) * 0.8 : occupied ? 2.2 + Math.sin(t * 9) * 0.5 : 1.1;
      this.glowMat.emissive.setHex(v.boosting ? 0x1c62ff : 0xff5a10);
    }
    this.seat('player', v.occupantDriverId === 'player', v, p, dt);
    this.seat('officer', occupied && v.occupantDriverId !== 'player' && distance < 45, v, p, dt);
  }

  dispose(): void {
    this.tailMat.dispose();
    this.headMat.dispose();
    this.redMat?.dispose();
    this.blueMat?.dispose();
    this.glowMat.dispose();
  }
}

/* ------------------------------------------------------------------ */
/* Sportbike                                                           */
/* ------------------------------------------------------------------ */

/** What the entity layer needs from anything on wheels or tracks. */
interface RoadVehicle {
  readonly root: THREE.Group;
  readonly phase: number;
  update(v: VehicleState, p: PlayerState, t: number, dt: number, night: number, distance: number): void;
  dispose(): void;
}

const BIKE_R = 0.315;
const BIKE_FRONT = -0.74;
const BIKE_REAR = 0.7;
/** Steering head: the fork, bars and front wheel turn about a raked axis through here. */
const BIKE_HEAD = { y: 0.98, z: -0.46, rake: 0.42 } as const;
const RUBBER = 0x131416;

/** Slick on a five-spoke rim with twin drilled discs; `w` is the tyre's half width. */
function buildBikeWheel(w: number): THREE.BufferGeometry {
  const pb = new PartBuilder();
  const tyreGeo = new THREE.TorusGeometry(BIKE_R - 0.062, 0.062, 14, 44);
  tyreGeo.scale(1, 1, w / 0.062);
  pb.add(tyreGeo, RUBBER, 0, 0, 0, { ry: Math.PI / 2 });
  const rim = new THREE.TorusGeometry(0.2, 0.014, 8, 40);
  rim.scale(1, 1, w / 0.02);
  pb.add(rim, 0x2b2d32, 0, 0, 0, { ry: Math.PI / 2 });
  for (const s of [-1, 1]) pb.add(new THREE.TorusGeometry(0.203, 0.0055, 6, 40), 0xf0f2f4, s * w * 0.72, 0, 0, { ry: Math.PI / 2 });
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    for (const k of [-0.16, 0.16]) pb.box(0x2b2d32, 0, Math.cos(a + k * 0.7) * 0.112, Math.sin(a + k * 0.7) * 0.112, 0.026, 0.185, 0.019, { rx: a + k });
  }
  pb.cyl(0xb9bec6, 0, 0, 0, 0.034, 0.034, w * 2 + 0.05, 16, { rz: Math.PI / 2 });
  for (const s of [-1, 1]) {
    const disc = new THREE.RingGeometry(0.082, 0.142, 36, 1);
    pb.add(disc, 0xd7dbe0, s * (w + 0.008), 0, 0, { ry: (s * Math.PI) / 2 });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      pb.cyl(0x1a1b1e, s * (w + 0.0095), Math.cos(a) * 0.112, Math.sin(a) * 0.112, 0.0085, 0.0085, 0.002, 8, { rz: Math.PI / 2 });
    }
  }
  return pb.build();
}

const LIME = 0xc9ff3a;

/** Cross-section of a loft: where it sits along z, its centre height and half extents. */
type Station = readonly [z: number, cy: number, hw: number, hh: number];
const squircle = (v: number, k: number): number => Math.sign(v) * Math.abs(v) ** k;

/**
 * Skin stretched over rounded sections, eased between them so panels read as pressed metal. `k` squares the corners;
 * `arc` limits it to part of the way round (0 is the top) and `span` to part of its length, for two-tone paint.
 */
function loft(stations: readonly Station[], k: number, ring = 30, steps = 5, arc: readonly [number, number] = [0, Math.PI * 2], span: readonly [number, number] = [0, 1]): THREE.BufferGeometry {
  const curves = [1, 2, 3].map((c) => new THREE.CatmullRomCurve3(stations.map((s) => new THREE.Vector3(s[0], s[c], 0)), false, 'centripetal'));
  const rows = (stations.length - 1) * steps;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= rows; j++) {
    const [cy, hw, hh] = curves.map((c) => c.getPoint(span[0] + (span[1] - span[0]) * (j / rows)));
    for (let i = 0; i <= ring; i++) {
      const a = arc[0] + (i / ring) * (arc[1] - arc[0]);
      pos.push(squircle(Math.sin(a), k) * Math.max(0.001, hw.y), cy.y + squircle(Math.cos(a), k) * Math.max(0.001, hh.y), cy.x);
    }
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < ring; i++) {
    const a = j * (ring + 1) + i;
    const b = a + ring + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Everything except the front end, in bike space: seat at 0.83 m, wheels touching y = 0. */
function buildBikeBody(): Record<'paint' | 'trim' | 'metal' | 'screen' | 'lamps' | 'tail', THREE.BufferGeometry> {
  // White panels take the owner's colour from the lacquer
  const paint = new PartBuilder();
  const white = 0xffffff;
  // Upper fairing: a sharp beak, flat shoulders, then a waist tucking in ahead of the rider's knees
  const shell: Station[] = [[-1.04, 0.845, 0.012, 0.01], [-0.98, 0.862, 0.085, 0.036], [-0.86, 0.89, 0.165, 0.085], [-0.7, 0.9, 0.222, 0.14], [-0.5, 0.855, 0.236, 0.19], [-0.28, 0.765, 0.226, 0.195], [-0.08, 0.66, 0.205, 0.14], [0.08, 0.58, 0.17, 0.06], [0.14, 0.555, 0.12, 0.015]];
  paint.add(loft(shell, 0.62), white);
  /** Patch lying `lift` proud of the fairing on one side, `arc` measured from the top. */
  const decal = (s: number, lift: number, from: number, to: number, a0: number, a1: number): THREE.BufferGeometry =>
    loft(shell.map(([z, cy, hw, hh]): Station => [z, cy, hw + lift, hh + lift]), 0.62, 10, 4, s > 0 ? [a0, a1] : [Math.PI * 2 - a1, Math.PI * 2 - a0], [from, to]);
  // Side cowl bridging the two, vented for the radiator
  paint.add(loft([[-0.4, 0.6, 0.1, 0.05], [-0.34, 0.57, 0.185, 0.13], [-0.2, 0.52, 0.205, 0.17], [-0.05, 0.47, 0.198, 0.14], [0.05, 0.42, 0.16, 0.07], [0.1, 0.4, 0.1, 0.02]], 0.6), white);
  // Belly pan sweeping under the engine to a chisel tail
  paint.add(loft([[-0.42, 0.37, 0.07, 0.06], [-0.37, 0.37, 0.16, 0.15], [-0.15, 0.36, 0.185, 0.17], [0.1, 0.32, 0.165, 0.13], [0.3, 0.255, 0.11, 0.065], [0.42, 0.225, 0.03, 0.015]], 0.58), white);
  // Tank: broad shoulders falling away to the saddle
  paint.add(loft([[-0.43, 0.97, 0.07, 0.04], [-0.36, 0.985, 0.155, 0.1], [-0.2, 1.0, 0.185, 0.125], [-0.02, 0.965, 0.165, 0.12], [0.12, 0.89, 0.105, 0.08], [0.17, 0.86, 0.06, 0.03]], 0.8), white);
  // Razor tail over the rear wheel
  paint.add(loft([[0.4, 0.885, 0.1, 0.04], [0.55, 0.925, 0.118, 0.06], [0.78, 1.0, 0.1, 0.055], [0.98, 1.065, 0.065, 0.034], [1.08, 1.095, 0.025, 0.01]], 0.7), white);
  for (const s of [-1, 1]) {
    // Ram-air winglets and the crease they grow from
    paint.box(white, s * 0.27, 0.8, -0.63, 0.1, 0.01, 0.1, { rz: -s * 0.4, rx: 0.12 });
    paint.box(white, s * 0.315, 0.8, -0.62, 0.01, 0.07, 0.1, { rz: -s * 0.1, rx: 0.12 });
  }

  const trim = new PartBuilder();
  const black = 0x15161a;
  const dark = 0x24262c;
  // Twin-spar frame, engine with finned barrels, radiator
  for (const s of [-1, 1]) {
    trim.box(0x3b3e46, s * 0.15, 0.74, -0.04, 0.045, 0.11, 0.62, { rx: 0.35 });
    trim.box(0x3b3e46, s * 0.14, 0.52, 0.22, 0.05, 0.32, 0.12);
    // Swingarm, rear-sets and plates
    trim.box(0x50545d, s * 0.115, 0.37, 0.45, 0.045, 0.085, 0.58, { rx: 0.16 });
    trim.cyl(0x8b9098, s * 0.24, 0.37, 0.27, 0.014, 0.014, 0.12, 10, { rz: Math.PI / 2 });
    trim.box(dark, s * 0.18, 0.43, 0.24, 0.015, 0.16, 0.1);
    // Race accents along the flanks
  }
  trim.box(dark, 0, 0.44, 0.0, 0.25, 0.28, 0.4);
  trim.box(0x3a3d45, 0, 0.64, -0.12, 0.22, 0.2, 0.22, { rx: 0.4 });
  for (let i = 0; i < 5; i++) trim.box(0x4a4e57, 0, 0.58 + i * 0.033, -0.12 - i * 0.014, 0.245, 0.01, 0.24, { rx: 0.4 });
  for (const s of [-1, 1]) trim.cyl(0x50545d, s * 0.145, 0.42, 0.06, 0.088, 0.088, 0.04, 24, { rz: Math.PI / 2 });
  trim.box(0x1b1d21, 0, 0.62, -0.43, 0.25, 0.28, 0.035, { rx: -0.2 });
  // Saddle, pillion pad, undertray, hugger, number-plate arm
  trim.add(loft([[0.08, 0.82, 0.06, 0.03], [0.14, 0.82, 0.11, 0.05], [0.3, 0.815, 0.145, 0.045], [0.45, 0.85, 0.13, 0.055], [0.53, 0.92, 0.1, 0.05], [0.56, 0.95, 0.06, 0.02]], 0.75), 0x1c1c20);
  trim.add(loft([[0.62, 1.0, 0.04, 0.012], [0.7, 1.022, 0.075, 0.025], [0.86, 1.075, 0.06, 0.022], [0.93, 1.1, 0.03, 0.008]], 0.7), 0x1c1c20);
  trim.box(black, 0, 0.83, 0.62, 0.17, 0.04, 0.5, { rx: -0.3 });
  trim.add(new THREE.TorusGeometry(BIKE_R + 0.02, 0.07, 8, 22, 1.2).rotateZ(1.25).rotateY(Math.PI / 2), black, 0, BIKE_R, BIKE_REAR);
  trim.box(black, 0, 0.82, 1.0, 0.05, 0.02, 0.3, { rx: 0.75 });
  trim.box(0xf4f1e6, 0, 0.68, 1.1, 0.16, 0.11, 0.012, { rx: 0.25 });
  // Chain run, sprocket and side stand
  trim.box(0x6b6f78, -0.145, 0.41, 0.4, 0.014, 0.012, 0.56, { rx: 0.13 });
  trim.box(0x6b6f78, -0.145, 0.27, 0.42, 0.014, 0.012, 0.56, { rx: -0.03 });
  trim.cyl(0x8b9098, -0.14, BIKE_R, BIKE_REAR, 0.1, 0.1, 0.012, 28, { rz: Math.PI / 2 });
  trim.cyl(dark, -0.2, 0.24, 0.18, 0.012, 0.012, 0.3, 8, { rx: 1.1 });
  // Graphics and lamp bezels are cut to the fairing so they follow its curves
  for (const s of [-1, 1]) {
    trim.add(decal(s, 0.0035, 0.3, 0.86, 1.98, 2.5), black);
    trim.add(decal(s, 0.004, 0.27, 0.82, 1.84, 1.92), LIME);
    trim.add(decal(s, 0.004, 0.115, 0.262, 0.3, 1.46), 0x08090b);
  }
  // Ram-air mouth, dash
  trim.add(new RoundedBoxGeometry(0.1, 0.05, 0.05, 3, 0.015), 0x08090b, 0, 0.832, -0.968, { rx: 0.5 });
  trim.box(0x08090b, 0, 1.09, -0.52, 0.18, 0.1, 0.03, { rx: -0.7 });
  // Mirrors on stalks
  for (const s of [-1, 1]) {
    trim.cyl(black, s * 0.2, 1.13, -0.58, 0.009, 0.009, 0.2, 8, { rz: -s * 1.0, rx: 0.1 });
    trim.sphere(black, s * 0.3, 1.18, -0.57, 0.055, 1.25, 0.7, 0.4, 14);
  }

  const metal = new PartBuilder();
  // Header pipes gathering into one upswept can on the right
  for (const k of [-0.09, -0.03, 0.03, 0.09]) metal.capsule(0x9a8a78, k, 0.44, -0.3, 0.019, 0.26, { rx: -0.35 });
  metal.capsule(0x9a8a78, 0.05, 0.27, 0.05, 0.03, 0.42, { rx: Math.PI / 2 });
  metal.capsule(0x9a8a78, 0.13, 0.35, 0.34, 0.027, 0.22, { rx: Math.PI / 2 - 0.55, rz: -0.25 });
  metal.cyl(0xc7ccd4, 0.205, 0.53, 0.66, 0.062, 0.055, 0.42, 24, { rx: Math.PI / 2 - 0.42 });
  metal.cyl(0x1a1b1f, 0.205, 0.622, 0.865, 0.048, 0.052, 0.05, 24, { rx: Math.PI / 2 - 0.42 });
  for (const s of [-1, 1]) metal.sphere(0xdfe5ea, s * 0.3, 1.18, -0.552, 0.046, 1.2, 0.66, 0.16, 14);
  metal.cyl(0xe2b04a, 0, 0.57, 0.36, 0.028, 0.028, 0.26, 14, { rx: 0.5 });
  metal.cyl(0xc0c5cc, 0, 1.115, -0.1, 0.045, 0.045, 0.012, 24, { rx: 0.1 });

  // Double-bubble screen: a blister leaning back from the beak
  const screen = loft([[-0.8, 1.0, 0.05, 0.02], [-0.7, 1.045, 0.13, 0.07], [-0.56, 1.1, 0.155, 0.125], [-0.44, 1.14, 0.14, 0.135], [-0.38, 1.18, 0.1, 0.1]], 0.9);

  const lamps = new PartBuilder();
  for (const s of [-1, 1]) {
    lamps.add(decal(s, 0.008, 0.132, 0.215, 0.56, 1.3), 0xffffff);
    lamps.add(decal(s, 0.008, 0.222, 0.25, 0.42, 1.38), 0xffffff);
  }
  const tail = new PartBuilder();
  for (const s of [-1, 1]) tail.box(0xffffff, s * 0.042, 1.055, 1.035, 0.07, 0.022, 0.05, { rz: s * 0.25, rx: 0.6 });

  return { paint: paint.build(), trim: trim.build(), metal: metal.build(), screen, lamps: lamps.build(), tail: tail.build() };
}

/** Fork, bars, mudguard and calipers, relative to the steering head and already raked. */
function buildBikeFork(): { fork: THREE.BufferGeometry; forkMetal: THREE.BufferGeometry; guard: THREE.BufferGeometry } {
  const dy = BIKE_R - BIKE_HEAD.y;
  const dz = BIKE_FRONT - BIKE_HEAD.z;
  const len = Math.hypot(dy, dz);
  const tilt = Math.atan2(-dz, -dy);
  const at = (k: number): [number, number] => [dy * k, dz * k];
  const trim = new PartBuilder();
  const metal = new PartBuilder();
  for (const s of [-1, 1]) {
    const [uy, uz] = at(0.28);
    metal.cyl(0xe0b04a, s * 0.105, uy, uz, 0.027, 0.027, len * 0.56, 16, { rx: tilt });
    const [ly, lz] = at(0.78);
    metal.cyl(0xc7ccd4, s * 0.105, ly, lz, 0.021, 0.021, len * 0.46, 16, { rx: tilt });
    trim.box(0x1d1f24, s * 0.105, dy + 0.03, dz + 0.03, 0.045, 0.11, 0.07, { rx: tilt });
    trim.box(0xd0a02c, s * 0.082, dy + 0.06, dz + 0.1, 0.035, 0.1, 0.055, { rx: tilt });
    // Clip-ons, grips and levers
    trim.cyl(0x33363d, s * 0.19, 0.005, 0.05, 0.012, 0.012, 0.18, 10, { rz: Math.PI / 2 - s * 0.14, rx: 0 });
    trim.cyl(0x0d0e10, s * 0.3, -0.01, 0.07, 0.018, 0.018, 0.125, 14, { rz: Math.PI / 2 - s * 0.14, ry: -s * 0.18 });
    trim.cyl(0x9aa0a8, s * 0.285, -0.012, 0.01, 0.005, 0.005, 0.15, 6, { rz: Math.PI / 2 - s * 0.14, ry: -s * 0.05 });
  }
  for (const k of [0.06, 0.26]) trim.box(0x24262c, 0, at(k)[0], at(k)[1], 0.28, 0.035, 0.09, { rx: tilt });
  trim.cyl(0x33363d, 0, dy, dz, 0.014, 0.014, 0.26, 10, { rz: Math.PI / 2 });
  const guard = new PartBuilder();
  const arc = new THREE.TorusGeometry(BIKE_R + 0.012, 0.062, 10, 30, 2.0);
  // Torus arc starts at +X: swing it up so it runs from ahead of the axle back over the crown
  arc.rotateZ(0.45);
  arc.rotateY(Math.PI / 2);
  arc.translate(0, dy, dz);
  guard.add(arc, 0xffffff);
  return { fork: trim.build(), forkMetal: metal.build(), guard: guard.build() };
}

class BikeView implements RoadVehicle {
  readonly root = new THREE.Group();
  readonly phase = Math.random();
  /** Leans about the tyre contact line. */
  private readonly lean = new THREE.Group();
  private readonly steer = new THREE.Group();
  private readonly front: THREE.Mesh;
  private readonly rear: THREE.Mesh;
  private readonly painted: THREE.Mesh[];
  private readonly casters: THREE.Mesh[] = [];
  private readonly tailMat: THREE.MeshStandardMaterial;
  private readonly headMat: THREE.MeshStandardMaterial;
  private readonly beam: THREE.Mesh;
  private readonly riders = new Map<string, { rig: HumanRig; hair: THREE.Mesh[]; mask: THREE.Mesh[] }>();
  private readonly gripL = new THREE.Object3D();
  private readonly gripR = new THREE.Object3D();
  private readonly spotL = new THREE.Vector3();
  private readonly spotR = new THREE.Vector3();
  private color = -1;
  private spin = 0;
  private lastSpeed = 0;
  private brake = 0;
  private pitch = 0;
  private tilt = 0;
  private tuck = 0;
  private casting = true;
  private groundY: number | null = null;

  constructor(v: VehicleState, private readonly kit: EntityKit) {
    const { lib } = kit;
    const body = kit.bike();
    const add = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = this.lean, cast = true): THREE.Mesh => {
      const mesh = new THREE.Mesh(g, m);
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      if (cast) this.casters.push(mesh);
      parent.add(mesh);
      return mesh;
    };
    this.tailMat = new THREE.MeshStandardMaterial({ color: 0x4a0508, emissive: 0xff0014, emissiveIntensity: 0.5, roughness: 0.2 });
    this.headMat = new THREE.MeshStandardMaterial({ color: 0xf4f6ff, emissive: 0xe6efff, emissiveIntensity: 0.8, roughness: 0.12 });
    const paint = lib.trafficPaint(v.colorHex ?? 0x16a34a);
    const trim = lib.painted(0.5, 0.25);
    this.root.add(this.lean);
    this.steer.position.set(0, BIKE_HEAD.y, BIKE_HEAD.z);
    this.lean.add(this.steer);
    this.painted = [add(body.paint, paint), add(body.guard, paint, this.steer)];
    add(body.trim, trim);
    add(body.metal, lib.chrome(0.24));
    add(body.fork, trim, this.steer);
    add(body.forkMetal, lib.chrome(0.2), this.steer);
    const screen = add(body.screen, lib.glass(0x18222a, 0.4, 0.8), this.lean, false);
    screen.renderOrder = 2;
    add(body.lamps, this.headMat, this.lean, false);
    add(body.tail, this.tailMat, this.lean, false);
    const wheelMat = lib.wheel();
    this.front = add(kit.geo('bike-wheel:front', () => buildBikeWheel(0.055)), wheelMat, this.steer);
    this.front.position.set(0, BIKE_R - BIKE_HEAD.y, BIKE_FRONT - BIKE_HEAD.z);
    this.rear = add(kit.geo('bike-wheel:rear', () => buildBikeWheel(0.085)), wheelMat);
    this.rear.position.set(0, BIKE_R, BIKE_REAR);
    this.gripL.position.set(-0.3, 0.03, 0.09);
    this.gripR.position.set(0.3, 0.03, 0.09);
    this.steer.add(this.gripL, this.gripR);
    this.root.add(kit.contact('blob', 0.95, 2.5, 0.8));
    for (const z of [BIKE_FRONT, BIKE_REAR]) {
      const patch = kit.contact('blob', 0.42, 0.8, 0.96);
      patch.position.z = z;
      this.root.add(patch);
    }
    this.beam = new THREE.Mesh(kit.geo('bike-beam', () => new THREE.PlaneGeometry(4, 13).rotateX(-Math.PI / 2).translate(0, 0.07, -7)), lib.streetPool(0xdfeaff, 0.4));
    this.beam.renderOrder = 2;
    this.root.add(this.beam);
  }

  private rider(key: 'hero' | 'npc', v: VehicleState): { rig: HumanRig; hair: THREE.Mesh[]; mask: THREE.Mesh[] } {
    let r = this.riders.get(key);
    if (!r) {
      const hero = key === 'hero' ? this.kit.hero() : null;
      const look = RIDER_LOOK([...v.id].reduce((h, c) => h * 7 + c.charCodeAt(0), 3) % 12);
      const rig = new HumanRig(this.kit, hero ?? plainParts(this.kit.human(look), this.kit.lib.painted(0.6, 0.05)));
      r = { rig, hair: hero ? dress(rig.head, hero.hair) : [], mask: hero ? dress(rig.head, hero.mask) : [] };
      this.riders.set(key, r);
      this.lean.add(rig.root);
    }
    return r;
  }

  update(v: VehicleState, p: PlayerState, t: number, dt: number, night: number, distance: number): void {
    this.root.visible = distance < 190;
    if (!this.root.visible) return;
    const cast = distance < 55;
    if (cast !== this.casting) {
      this.casting = cast;
      for (const m of this.casters) m.castShadow = cast;
    }
    const color = v.colorHex ?? 0x16a34a;
    if (color !== this.color) {
      this.color = color;
      for (const m of this.painted) m.material = this.kit.lib.trafficPaint(color);
    }
    const target = groundAt(v.pos.x, v.pos.z);
    this.groundY = this.groundY === null || Math.abs(this.groundY - target) > 1 ? target : damp(this.groundY, target, 14, dt);
    this.root.position.set(v.pos.x, v.pos.y + this.groundY, v.pos.z);
    this.root.rotation.y = v.yaw;

    const mine = v.occupantDriverId === 'player';
    const occupied = mine || v.occupantDriverId !== null || v.driver === 'ai';
    const accel = dt > 0 ? (v.speed - this.lastSpeed) / dt : 0;
    this.lastSpeed = v.speed;
    this.pitch = damp(this.pitch, THREE.MathUtils.clamp(accel * 0.006, -0.07, 0.09), 7, dt);
    // Contract lean is already a roll about local Z; an empty bike rests on its side stand
    this.tilt = damp(this.tilt, occupied ? v.leanAngle ?? 0 : 0.17, 11, dt);
    this.lean.rotation.set(Math.max(0, this.pitch) * 0.6, 0, this.tilt);
    this.lean.position.y = occupied ? Math.sin(t * 58) * 0.002 : 0;
    this.spin = (this.spin - (v.speed / BIKE_R) * dt) % (Math.PI * 2);
    this.front.rotation.x = this.rear.rotation.x = this.spin;
    this.steer.rotation.y = occupied ? -v.steerAngle * 0.55 * (1 - clamp01(Math.abs(v.speed) / 30) * 0.7) : 0.32;
    this.brake = damp(this.brake, occupied && accel < -6 && Math.abs(v.speed) > 0.6 ? 1 : 0, 18, dt);
    this.tailMat.emissiveIntensity = (occupied ? 1.3 + night * 1.2 : 0.15) + this.brake * 4;
    this.headMat.emissiveIntensity = damp(this.headMat.emissiveIntensity, occupied ? 3.4 + night * 5 : 0.3, 9, dt);
    this.beam.visible = occupied && night > 0.05 && distance < 120;

    for (const [key, r] of this.riders) r.rig.root.visible = occupied && (key === 'hero') === mine;
    if (!occupied || distance > 110) return;
    const who = this.rider(mine ? 'hero' : 'npc', v);
    who.rig.root.visible = true;
    who.rig.castShadows(cast);
    for (const m of who.mask) m.visible = p.isMasked;
    for (const m of who.hair) m.visible = !p.isMasked;
    this.tuck = damp(this.tuck, clamp01(Math.abs(v.speed) / 24), 4, dt);
    this.root.updateWorldMatrix(true, true);
    who.rig.straddle(this.gripL.getWorldPosition(this.spotL), this.gripR.getWorldPosition(this.spotR), this.tuck, -v.steerAngle * 0.7, dt);
    // Keep the eyes level through the bend
    who.rig.head.rotation.z = -this.tilt * 0.55;
  }

  dispose(): void {
    this.tailMat.dispose();
    this.headMat.dispose();
  }
}

/* ------------------------------------------------------------------ */
/* Armoured SWAT tank                                                  */
/* ------------------------------------------------------------------ */

const TANK_NAVY = 0x25313f;
const TANK_OLIVE = 0x3d4636;
/** Barrel axis and muzzle, from the turret ring. The simulation fires from 2.2 m over the hull centre. */
const TURRET_Y = 1.56;
const BARREL_Y = 0.52;
const TRACK = { front: -2.35, rear: 2.35, r: 0.44, y: 0.5, x: 1.5, w: 0.66 } as const;
const TRACK_LINKS = 46;
const TRACK_LENGTH = (TRACK.rear - TRACK.front) * 2 + Math.PI * 2 * TRACK.r;

interface TankGeometry {
  hull: THREE.BufferGeometry;
  steel: THREE.BufferGeometry;
  turret: THREE.BufferGeometry;
  barrel: THREE.BufferGeometry;
  red: THREE.BufferGeometry;
  blue: THREE.BufferGeometry;
  lamps: THREE.BufferGeometry;
  wheel: THREE.BufferGeometry;
}

function buildTank(): TankGeometry {
  const hull = new PartBuilder();
  // Lower tub and a sloped glacis
  hull.add(extrudeProfile(polygon([[-2.96, 0.86], [-2.62, 1.14], [-1.7, 1.5], [2.35, 1.54], [2.86, 1.3], [2.7, 0.58], [-2.5, 0.46]]), 2.34, 0.06), TANK_NAVY);
  for (const s of [-1, 1]) {
    // Mudguards over the tracks, angled at the nose, with bolted side skirts
    hull.box(TANK_NAVY, s * 1.5, 1.14, 0.12, 0.84, 0.07, 5.2);
    hull.box(TANK_NAVY, s * 1.5, 1.0, -2.7, 0.84, 0.06, 0.62, { rx: -0.55 });
    hull.box(TANK_NAVY, s * 1.5, 1.02, 2.86, 0.84, 0.06, 0.42, { rx: 0.7 });
    for (let i = 0; i < 5; i++) {
      const z = -1.84 + i * 0.96;
      hull.box(i % 2 ? TANK_OLIVE : 0x2c3947, s * 1.9, 0.93, z, 0.07, 0.48, 0.92, { rz: s * 0.06 });
      for (const k of [-0.36, 0.36]) for (const y of [0.78, 1.08]) hull.cyl(0x6a727c, s * 1.94, y, z + k, 0.022, 0.022, 0.02, 8, { rz: Math.PI / 2 });
    }
    // Stowage bins and tow cable
    hull.box(TANK_OLIVE, s * 1.5, 1.3, 1.3, 0.62, 0.26, 1.2);
    hull.box(0x2c3947, s * 1.5, 1.45, 1.3, 0.66, 0.04, 1.24);
    hull.box(TANK_OLIVE, s * 1.5, 1.28, -0.6, 0.56, 0.2, 0.8);
    hull.capsule(0x5a6068, s * 0.98, 1.57, 0.4, 0.022, 2.6, { rx: Math.PI / 2 });
  }
  // Reactive bricks up the glacis, engine louvres, hatches, headlamp guards
  for (let r = 0; r < 2; r++) for (let i = 0; i < 5; i++) hull.box(r ? TANK_OLIVE : 0x2f3c4b, -0.88 + i * 0.44, 1.24 + r * 0.17, -2.46 + r * 0.44, 0.4, 0.1, 0.38, { rx: -0.37 });
  for (let i = 0; i < 7; i++) hull.box(0x141a21, 0, 1.56, 1.3 + i * 0.15, 1.5, 0.03, 0.08);
  hull.box(0x1d2630, 0, 0.84, -2.94, 1.3, 0.22, 0.05, { rx: -0.1 });
  for (const s of [-1, 1]) {
    hull.cyl(0x39424c, s * 0.68, 0.8, -2.9, 0.07, 0.07, 0.14, 12, { rx: Math.PI / 2 });
    hull.box(0x39424c, s * 0.95, 1.18, -2.66, 0.28, 0.2, 0.16);
    hull.box(0x39424c, s * 0.8, 0.7, 2.82, 0.24, 0.2, 0.12);
  }

  const steel = new PartBuilder();
  for (const s of [-1, 1]) {
    // Return rollers and the plate the road wheels hang from
    steel.box(0x161b21, s * 1.2, 0.56, 0, 0.1, 0.5, 4.6);
    for (const z of [-1.3, 0, 1.3]) steel.cyl(0x2b323b, s * 1.5, 0.84, z, 0.09, 0.09, 0.6, 14, { rz: Math.PI / 2 });
    steel.cyl(0x4b535d, s * 0.72, 0.94, 2.9, 0.11, 0.11, 0.34, 18, { rx: Math.PI / 2 });
    steel.cyl(0x0b0d10, s * 0.72, 0.94, 3.075, 0.085, 0.085, 0.01, 18, { rx: Math.PI / 2 });
  }

  const turret = new PartBuilder();
  // Faceted wedge: cheeks angled back from the mantlet, bustle behind
  const plan = polygon([[-0.5, 1.42], [0.5, 1.42], [1.22, 0.52], [1.28, -0.9], [0.9, -1.72], [-0.9, -1.72], [-1.28, -0.9], [-1.22, 0.52]]);
  const shell = new THREE.ExtrudeGeometry(plan, { depth: 0.62, bevelEnabled: true, bevelSize: 0.14, bevelThickness: 0.1, bevelSegments: 2, bevelOffset: -0.14 });
  shell.rotateX(-Math.PI / 2);
  turret.add(shell, TANK_NAVY, 0, 0.16, 0);
  turret.cyl(0x1b232c, 0, 0.06, 0, 1.12, 1.18, 0.16, 36);
  turret.box(TANK_OLIVE, 0, BARREL_Y, -1.38, 0.74, 0.5, 0.34);
  turret.cyl(0x2f3c4b, 0, BARREL_Y, -1.58, 0.2, 0.3, 0.36, 24, { rx: -Math.PI / 2 });
  for (const s of [-1, 1]) {
    turret.box(TANK_OLIVE, s * 0.985, 0.54, -0.99, 0.08, 0.4, 0.8, { ry: s * 0.675 });
    // Smoke dischargers, grab rails
    for (let i = 0; i < 4; i++) turret.cyl(0x171c22, s * (1.28 + (i % 2) * 0.05), 0.72, -0.28 + i * 0.13, 0.045, 0.045, 0.24, 12, { rz: -s * 0.9, rx: -0.4 });
    turret.capsule(0x6a727c, s * 1.24, 0.96, 0.6, 0.016, 0.8, { rx: Math.PI / 2 });
  }
  turret.cyl(0x2f3c4b, 0.5, 0.98, 0.25, 0.32, 0.36, 0.16, 28);
  turret.cyl(TANK_OLIVE, 0.5, 1.08, 0.25, 0.28, 0.28, 0.05, 28);
  for (let i = 0; i < 6; i++) turret.box(0x0d2230, 0.5 + Math.cos(i * 1.05) * 0.325, 0.99, 0.25 + Math.sin(i * 1.05) * 0.325, 0.07, 0.07, 0.13, { ry: -i * 1.05 });
  turret.cyl(0x2f3c4b, -0.52, 0.94, 0.2, 0.28, 0.3, 0.08, 28);
  turret.box(0x1b232c, -0.46, 1.06, -0.66, 0.3, 0.26, 0.34);
  turret.box(0x0d2230, -0.46, 1.08, -0.84, 0.22, 0.14, 0.02);
  // Roof gun and whip aerials
  turret.box(0x171c22, 0.5, 1.28, -0.06, 0.1, 0.12, 0.5);
  turret.cyl(0x171c22, 0.5, 1.29, -0.62, 0.022, 0.022, 0.7, 12, { rx: Math.PI / 2 });
  turret.cyl(0x171c22, 0.5, 1.17, -0.02, 0.03, 0.03, 0.2, 10);
  for (const s of [-1, 1]) turret.cyl(0x171c22, s * 0.86, 1.72, 1.5, 0.006, 0.014, 1.6, 6, { rx: 0.1 });
  turret.box(0x1b232c, 0, 0.56, 1.9, 1.7, 0.4, 0.3);
  // Light bar base
  turret.box(0x0f1318, 0, 0.97, 1.0, 1.5, 0.08, 0.3);
  turret.box(0xd9dee4, 0, 1.06, 1.0, 0.16, 0.13, 0.24);

  const barrel = new PartBuilder();
  barrel.cyl(0x2a333d, 0, 0, -1.0, 0.1, 0.13, 2.0, 24, { rx: -Math.PI / 2 });
  barrel.cyl(0x33404d, 0, 0, -1.05, 0.155, 0.155, 0.5, 24, { rx: Math.PI / 2 });
  barrel.cyl(0x2a333d, 0, 0, -2.1, 0.1, 0.1, 0.4, 24, { rx: Math.PI / 2 });
  barrel.cyl(0x1a2027, 0, 0, -2.42, 0.155, 0.155, 0.32, 24, { rx: Math.PI / 2 });
  for (const k of [-2.36, -2.48]) for (const s of [-1, 1]) barrel.box(0x07090b, s * 0.13, 0, k, 0.07, 0.15, 0.05);
  barrel.cyl(0x050607, 0, 0, -2.583, 0.082, 0.082, 0.006, 20, { rx: Math.PI / 2 });

  const lights = (side: number): THREE.BufferGeometry => {
    const pb = new PartBuilder();
    pb.add(new RoundedBoxGeometry(0.58, 0.15, 0.24, 3, 0.05), 0xffffff, side * 0.4, 1.075, 1.0);
    return pb.build();
  };
  const lamps = new PartBuilder();
  for (const s of [-1, 1]) {
    lamps.cyl(0xffffff, s * 0.89, 1.18, -2.75, 0.06, 0.06, 0.02, 18, { rx: Math.PI / 2 });
    lamps.cyl(0xffffff, s * 1.02, 1.18, -2.75, 0.045, 0.045, 0.02, 18, { rx: Math.PI / 2 });
  }

  const wheel = new PartBuilder();
  wheel.cyl(0x14171b, 0, 0, 0, 0.33, 0.33, 0.52, 30, { rz: Math.PI / 2 });
  for (const s of [-1, 1]) {
    wheel.cyl(0x4b5663, s * 0.255, 0, 0, 0.25, 0.27, 0.05, 30, { rz: s * Math.PI / 2 });
    wheel.cyl(0x6a727c, s * 0.29, 0, 0, 0.09, 0.1, 0.05, 18, { rz: s * Math.PI / 2 });
    for (let i = 0; i < 8; i++) wheel.cyl(0x8c949e, s * 0.286, Math.cos(i * 0.785) * 0.17, Math.sin(i * 0.785) * 0.17, 0.02, 0.02, 0.02, 8, { rz: Math.PI / 2 });
  }
  return {
    hull: hull.build(), steel: steel.build(), turret: turret.build(), barrel: barrel.build(),
    red: lights(-1), blue: lights(1), lamps: lamps.build(), wheel: wheel.build()
  };
}

/** One cast track shoe with its guide horn and grouser bar. Local +Y points away from the wheels. */
function buildTrackLink(): THREE.BufferGeometry {
  const pb = new PartBuilder();
  const pitch = TRACK_LENGTH / TRACK_LINKS;
  pb.box(0x2a2d31, 0, 0, 0, TRACK.w, 0.05, pitch * 0.86);
  pb.box(0x43474d, 0, 0.035, 0, TRACK.w * 0.96, 0.035, pitch * 0.3);
  for (const s of [-1, 1]) pb.box(0x1a1c1f, s * TRACK.w * 0.33, 0.032, 0, 0.13, 0.03, pitch * 0.66);
  pb.box(0x383c42, 0, -0.05, 0, 0.06, 0.07, pitch * 0.4);
  return pb.build();
}

class TankView implements RoadVehicle {
  readonly root = new THREE.Group();
  readonly phase = Math.random();
  private readonly hull = new THREE.Group();
  private readonly turret = new THREE.Group();
  private readonly barrel: THREE.Mesh;
  private readonly wheels: THREE.Mesh[] = [];
  private readonly links: THREE.InstancedMesh;
  private readonly redMat: THREE.MeshStandardMaterial;
  private readonly blueMat: THREE.MeshStandardMaterial;
  private readonly headMat: THREE.MeshStandardMaterial;
  private readonly flash: THREE.Mesh;
  private readonly pose = new THREE.Object3D();
  /** Track travel per side; they part ways when the hull pivots. */
  private readonly travel = [0, 0];
  private lastYaw: number | null = null;
  private lastSpeed = 0;
  private pitch = 0;
  private recoil = 0;
  private groundY: number | null = null;

  constructor(private readonly kit: EntityKit) {
    const { lib } = kit;
    const geo = kit.tank();
    const add = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D, cast = true): THREE.Mesh => {
      const mesh = new THREE.Mesh(g, m);
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const armour = lib.painted(0.58, 0.28);
    const steel = lib.painted(0.45, 0.6);
    this.root.add(this.hull, kit.contact('chassis', 5.2, 8, 0.95));
    add(geo.hull, armour, this.hull);
    add(geo.steel, steel, this.root);
    this.turret.position.y = TURRET_Y;
    this.hull.add(this.turret);
    add(geo.turret, armour, this.turret);
    this.barrel = add(geo.barrel, steel, this.turret);
    this.barrel.position.set(0, BARREL_Y, -1.55);
    this.redMat = new THREE.MeshStandardMaterial({ color: 0x5c0a10, emissive: 0xff0020, emissiveIntensity: 0.2, roughness: 0.2 });
    this.blueMat = new THREE.MeshStandardMaterial({ color: 0x0a1c5c, emissive: 0x1c50ff, emissiveIntensity: 0.2, roughness: 0.2 });
    this.headMat = new THREE.MeshStandardMaterial({ color: 0xf4f1e6, emissive: 0xffecc4, emissiveIntensity: 2, roughness: 0.12 });
    add(geo.red, this.redMat, this.turret, false);
    add(geo.blue, this.blueMat, this.turret, false);
    add(geo.lamps, this.headMat, this.hull, false);

    // Stencilled plates: both bustle sides, the rear bin and the nose
    const plate = (w: number, h: number): { geo: THREE.BufferGeometry; mat: THREE.Material } => ({
      geo: kit.geo(`swat-plate:${w}`, () => new THREE.PlaneGeometry(w, h)),
      mat: lib.sign('SWAT', { width: w, height: h, background: '#10161d', color: '#f4f7fa', border: '#f4f7fa', emissive: 0.5 })
    });
    const fix = (w: number, h: number, parent: THREE.Object3D, x: number, y: number, z: number, rx: number, ry: number): void => {
      const { geo: g, mat } = plate(w, h);
      const m = new THREE.Mesh(g, mat);
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, 0, 'YXZ');
      parent.add(m);
    };
    for (const s of [-1, 1]) fix(1.1, 0.36, this.turret, s * 1.305, 0.52, 0.28, 0, (s * Math.PI) / 2 + s * 0.03);
    fix(1.2, 0.3, this.turret, 0, 0.56, 2.056, 0, 0);
    fix(1.24, 0.26, this.hull, 0, 0.85, -2.985, 0.06, Math.PI);

    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) {
      const w = add(geo.wheel, steel, this.root);
      const end = i === 0 || i === 5;
      w.position.set(s * TRACK.x, end ? TRACK.y + 0.1 : 0.39, TRACK.front + (i / 5) * (TRACK.rear - TRACK.front));
      this.wheels.push(w);
    }
    this.links = new THREE.InstancedMesh(kit.geo('track-link', buildTrackLink), steel, TRACK_LINKS * 2);
    this.links.castShadow = true;
    this.links.receiveShadow = true;
    this.links.frustumCulled = false;
    this.root.add(this.links);
    this.layTracks();

    this.flash = new THREE.Mesh(kit.geo('cannon-flash', () => {
      const cone = new THREE.ConeGeometry(0.34, 1.5, 16, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -3.3);
      const ring = new THREE.ConeGeometry(0.6, 0.5, 16, 1, true).rotateX(Math.PI / 2).translate(0, 0, -2.7);
      return mergeGeometries([cone, ring]);
    }), lib.material('cannon-flash', () => new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 4.6, 1.3), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })));
    this.flash.visible = false;
    this.barrel.add(this.flash);
  }

  fire(): void {
    this.recoil = 1;
  }

  /** Lays every shoe along the stadium-shaped run, offset by how far that side has rolled. */
  private layTracks(): void {
    const straight = TRACK.rear - TRACK.front;
    const bend = Math.PI * TRACK.r;
    for (const side of [0, 1]) {
      for (let i = 0; i < TRACK_LINKS; i++) {
        let d = (((i / TRACK_LINKS) * TRACK_LENGTH + this.travel[side]) % TRACK_LENGTH + TRACK_LENGTH) % TRACK_LENGTH;
        const o = this.pose;
        // Top run moves forward, nose down, bottom run back, tail up
        if (d < straight) {
          const z = TRACK.rear - d;
          o.position.set(0, TRACK.y + TRACK.r - Math.abs(Math.sin((z - TRACK.front) * 2.4)) * 0.025, z);
          o.rotation.x = 0;
        } else if ((d -= straight) < bend) {
          const a = d / TRACK.r;
          o.position.set(0, TRACK.y + Math.cos(a) * TRACK.r, TRACK.front - Math.sin(a) * TRACK.r);
          o.rotation.x = -a;
        } else if ((d -= bend) < straight) {
          o.position.set(0, TRACK.y - TRACK.r, TRACK.front + d);
          o.rotation.x = Math.PI;
        } else {
          const a = (d - straight) / TRACK.r;
          o.position.set(0, TRACK.y - Math.cos(a) * TRACK.r, TRACK.rear + Math.sin(a) * TRACK.r);
          o.rotation.x = Math.PI - a;
        }
        o.position.x = (side ? 1 : -1) * TRACK.x;
        o.updateMatrix();
        this.links.setMatrixAt(side * TRACK_LINKS + i, o.matrix);
      }
    }
    this.links.instanceMatrix.needsUpdate = true;
  }

  update(v: VehicleState, _p: PlayerState, t: number, dt: number, night: number, distance: number): void {
    this.root.visible = distance < 260;
    const target = groundAt(v.pos.x, v.pos.z);
    this.groundY = this.groundY === null || Math.abs(this.groundY - target) > 1 ? target : damp(this.groundY, target, 8, dt);
    this.root.position.set(v.pos.x, v.pos.y + this.groundY, v.pos.z);
    this.root.rotation.y = v.yaw;
    const turned = this.lastYaw === null ? 0 : Math.atan2(Math.sin(v.yaw - this.lastYaw), Math.cos(v.yaw - this.lastYaw));
    this.lastYaw = v.yaw;
    const roll = v.speed * dt;
    if (Math.abs(roll) + Math.abs(turned) > 1e-5) {
      // Turning left (positive yaw) drives the right-hand track on ahead
      this.travel[0] += roll - turned * TRACK.x;
      this.travel[1] += roll + turned * TRACK.x;
      this.wheels.forEach((w, i) => (w.rotation.x = -this.travel[i < 6 ? 0 : 1] / 0.33));
      this.layTracks();
    }
    const accel = dt > 0 ? (v.speed - this.lastSpeed) / dt : 0;
    this.lastSpeed = v.speed;
    this.recoil = Math.max(0, this.recoil - dt * 2.2);
    const kick = this.recoil > 0 ? Math.sin(Math.sqrt(1 - this.recoil) * Math.PI) : 0;
    this.pitch = damp(this.pitch, THREE.MathUtils.clamp(accel * 0.004, -0.03, 0.03), 5, dt);
    const aim = (v.turretYaw ?? v.yaw) - v.yaw;
    this.turret.rotation.y = aim;
    const alive = v.hp > 0;
    const idle = alive ? 1 : 0;
    this.hull.rotation.set(this.pitch + kick * 0.035 * Math.cos(aim), 0, kick * 0.03 * Math.sin(aim) + Math.sin(t * 31) * 0.0012 * idle);
    this.hull.position.y = Math.sin(t * 38) * 0.004 * idle;
    this.barrel.position.z = -1.55 + 0.62 * kick;
    this.flash.visible = this.recoil > 0.84;
    if (this.flash.visible) {
      this.flash.rotation.z = t * 90;
      this.flash.scale.setScalar(0.8 + Math.random() * 0.5);
    }
    const on = alive && (v.sirenOn || v.driver === 'ai');
    const cycle = (t * 2.6 + this.phase) % 1;
    const strobe = (Math.sin(t * 52) > -0.3 ? 1 : 0.25) * (1 + night * 0.6);
    this.redMat.emissiveIntensity = on ? (cycle < 0.5 ? 5 * strobe : 0.15) : 0.2;
    this.blueMat.emissiveIntensity = on ? (cycle < 0.5 ? 0.15 : 9 * strobe) : 0.2;
    this.headMat.emissiveIntensity = alive ? 2.4 + night * 4 : 0.1;
  }

  dispose(): void {
    this.links.dispose();
    this.redMat.dispose();
    this.blueMat.dispose();
    this.headMat.dispose();
  }
}

/* ------------------------------------------------------------------ */
/* Police helicopter                                                   */
/* ------------------------------------------------------------------ */

/** Searchlight mount under the nose, in the helicopter's own frame. */
const LAMP = new THREE.Vector3(0, -1.32, -1.55);
const SPOT_RADIUS = 4.4;
/** The shared contract's `pos` is the middle of the cabin; the skids hang 1.6 m below. */
const HELI_NAVY = 0x16243c;
const HELI_WHITE = 0xe9edf2;

interface HeliGeometry {
  shell: THREE.BufferGeometry;
  trim: THREE.BufferGeometry;
  glass: THREE.BufferGeometry;
  rotor: THREE.BufferGeometry;
  tailRotor: THREE.BufferGeometry;
}

function buildHeli(): HeliGeometry {
  const shell = new PartBuilder();
  // Lofted cabin running into a slender boom: [z, centre y, half width, half height]
  const stations: Station[] = [
    [-2.5, -0.5, 0.05, 0.05], [-2.36, -0.47, 0.42, 0.34], [-1.95, -0.34, 0.72, 0.58], [-1.3, -0.14, 0.9, 0.82], [-0.5, 0.0, 0.96, 0.96], [0.5, 0.02, 0.94, 0.94],
    [1.2, 0.12, 0.74, 0.76], [1.8, 0.28, 0.42, 0.46], [2.5, 0.36, 0.28, 0.3], [4.0, 0.46, 0.2, 0.21], [5.5, 0.56, 0.13, 0.14], [5.75, 0.57, 0.02, 0.02]
  ];
  const sq = (v: number): number => squircle(v, 0.8);
  // White cabin over a navy belly; the boom is navy all round
  const waist = 1.72;
  shell.add(loft(stations, 0.8, 30, 4, [-waist, waist], [0, 0.62]), HELI_WHITE);
  shell.add(loft(stations, 0.8, 24, 4, [waist, Math.PI * 2 - waist], [0, 0.62]), HELI_NAVY);
  shell.add(loft(stations, 0.8, 36, 3, [0, Math.PI * 2], [0.62, 1]), HELI_NAVY);
  const more = new PartBuilder();
  // Engine deck, exhausts, tail fin and stabilisers
  more.add(new RoundedBoxGeometry(1.0, 0.46, 2.3, 4, 0.16), HELI_NAVY, 0, 1.06, 0.35);
  for (const s of [-1, 1]) {
    more.cyl(0x2b323b, s * 0.36, 1.12, 1.55, 0.14, 0.17, 0.5, 20, { rx: Math.PI / 2 - 0.2, ry: s * 0.25 });
    more.cyl(0x0b0d10, s * 0.5, 1.07, -0.78, 0.12, 0.12, 0.1, 20, { rx: Math.PI / 2 });
    more.box(HELI_NAVY, s * 0.62, 0.5, 4.5, 1.05, 0.05, 0.42);
    more.box(HELI_WHITE, s * 1.15, 0.55, 4.52, 0.05, 0.42, 0.5);
  }
  more.add(extrudeProfile(polygon([[4.9, 0.5], [5.75, 1.75], [6.15, 1.75], [5.95, 0.6], [6.0, -0.05], [5.7, -0.1]]), 0.1, 0.03), HELI_NAVY);
  more.box(0xe2b43c, 0, 1.62, 5.95, 0.12, 0.14, 0.4);
  const joined = mergeGeometries([shell.build(), more.build()], false);

  const trim = new PartBuilder();
  const gun = 0x1d2229;
  // Skids on bowed cross-tubes, toes curled up
  for (const s of [-1, 1]) {
    trim.capsule(gun, s * 1.12, -1.58, -0.1, 0.055, 2.9, { rx: Math.PI / 2 });
    trim.capsule(gun, s * 1.12, -1.48, -1.78, 0.05, 0.34, { rx: Math.PI / 2 - 0.65 });
    for (const z of [-0.95, 0.75]) trim.capsule(gun, s * 0.86, -1.2, z, 0.045, 0.78, { rz: s * 0.62 });
    trim.box(gun, s * 1.06, -1.1, -0.1, 0.24, 0.035, 1.6);
    // Door seams, handles and sill guns
    for (const z of [-1.02, -0.02, 0.92]) trim.box(0x0e141d, s * 0.95, 0.05, z, 0.05, 1.1, 0.016);
    trim.box(0x8c949e, s * 0.975, -0.12, 0.72, 0.03, 0.03, 0.14);
    trim.cyl(gun, s * 1.0, -0.86, -0.75, 0.07, 0.07, 0.5, 14, { rx: Math.PI / 2 });
    trim.cyl(0x0b0d10, s * 1.0, -0.86, -1.2, 0.028, 0.028, 0.5, 12, { rx: Math.PI / 2 });
  }
  // Mast, swashplate, cutters, aerials, nose camera ball and the lamp yoke
  trim.cyl(0x2b323b, 0, 1.5, 0.1, 0.09, 0.16, 0.56, 18);
  trim.cyl(0x4b535d, 0, 1.44, 0.1, 0.2, 0.2, 0.06, 24);
  trim.sphere(gun, 0, -0.96, -2.05, 0.2, 1, 1, 1, 22);
  trim.sphere(0x0c2030, 0, -0.98, -2.2, 0.09, 1, 1, 0.8, 16);
  trim.cyl(gun, 0, -1.0, LAMP.z, 0.06, 0.09, 0.3, 14);
  trim.box(gun, 0, 1.36, -0.85, 0.05, 0.4, 0.24, { rx: -0.4 });
  trim.cyl(gun, 0, 1.0, 3.0, 0.012, 0.012, 0.7, 6, { rx: 0.5 });
  // Crew in flight helmets
  for (const s of [-1, 1]) {
    trim.capsule(0x1c2738, s * 0.36, -0.28, -0.95, 0.2, 0.3);
    trim.sphere(0xe9edf2, s * 0.36, 0.2, -1.0, 0.15, 1, 1.05, 1.05, 18);
    trim.sphere(0x10141a, s * 0.36, 0.19, -1.06, 0.125, 1, 0.6, 1, 16);
  }

  // Wraparound canopy: the nose loft pushed out a touch, cut to the window area
  const glassPos: number[] = [];
  const glassIdx: number[] = [];
  const rows = 12;
  const cols = 28;
  const sample = (z: number): [number, number, number] => {
    let k = 0;
    while (k < stations.length - 2 && stations[k + 1][0] < z) k++;
    const a = stations[k];
    const b = stations[k + 1];
    const f = clamp01((z - a[0]) / (b[0] - a[0]));
    return [a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, a[3] + (b[3] - a[3]) * f];
  };
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) {
    const z = -2.32 + (r / rows) * 1.28;
    const [cy, hw, hh] = sample(z);
    const a = (c / cols - 0.5) * 2 * (1.28 + 0.34 * (1 - r / rows));
    glassPos.push(sq(Math.sin(a)) * (hw + 0.022), cy + sq(Math.cos(a)) * (hh + 0.022), z);
  }
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const a = r * (cols + 1) + c;
    const b = a + cols + 1;
    glassIdx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const canopy = new THREE.BufferGeometry();
  canopy.setAttribute('position', new THREE.Float32BufferAttribute(glassPos, 3));
  canopy.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((glassPos.length / 3) * 2), 2));
  canopy.setIndex(glassIdx);
  canopy.computeVertexNormals();
  const panes = [canopy.toNonIndexed()];
  for (const s of [-1, 1]) for (const [z, w] of [[-0.53, 0.84], [0.45, 0.78]]) {
    panes.push(new THREE.BoxGeometry(0.03, 0.62, w).rotateZ(s * 0.07).translate(s * 0.965, 0.34, z).toNonIndexed());
  }
  for (const g of panes) for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);

  const rotor = new PartBuilder();
  rotor.cyl(0x4b535d, 0, 0, 0, 0.17, 0.2, 0.16, 20);
  for (let i = 0; i < 4; i++) rotor.at(0, 0, 0, (i * Math.PI) / 2, () => {
    rotor.box(0x2b323b, 0, 0.03, -0.5, 0.11, 0.06, 0.9);
    rotor.box(0x15181c, 0, 0.03, -2.75, 0.26, 0.03, 3.9, { rz: 0.07 });
    rotor.box(0xe2b43c, 0, 0.03, -4.62, 0.262, 0.032, 0.34, { rz: 0.07 });
  });
  const tailRotor = new PartBuilder();
  tailRotor.cyl(0x4b535d, 0, 0, 0, 0.07, 0.07, 0.16, 14, { rz: Math.PI / 2 });
  for (let i = 0; i < 2; i++) tailRotor.box(0x15181c, 0.05, 0, 0, 0.02, 1.5, 0.13, { rx: (i * Math.PI) / 2 });
  return { shell: joined, trim: trim.build(), glass: mergeGeometries(panes, false), rotor: rotor.build(), tailRotor: tailRotor.build() };
}

/** Hazy shaft of light: brightest at the lamp, soft at the silhouette, with dust drifting through it. */
function searchlightMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uPower: { value: 1 } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vV;
      varying vec3 vW;
      void main() {
        vUv = uv;
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xyz;
        vec4 mv = viewMatrix * w;
        // Cone is stretched hard along its axis: normals come from the stretched surface
        vN = normalize(mat3(viewMatrix) * mat3(modelMatrix) * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uPower;
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vV;
      varying vec3 vW;
      void main() {
        float rim = abs(dot(normalize(vN), normalize(vV)));
        float body = smoothstep(0.0, 0.85, rim);
        // uv.y runs 1 at the lamp to 0 on the ground
        float fall = mix(0.3, 1.0, pow(vUv.y, 1.8));
        float ground = smoothstep(0.0, 0.05, vUv.y);
        float dust = 0.86 + 0.14 * sin(vW.y * 1.7 + uTime * 1.3 + sin(vW.x * 0.9 + uTime * 0.4) * 2.0) * sin(vW.z * 1.1 - uTime * 0.7);
        float a = body * fall * ground * dust * uPower;
        gl_FragColor = vec4(vec3(0.82, 0.92, 1.0) * a, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
}

class HelicopterView {
  readonly root = new THREE.Group();
  /** Cone and ground pool live in world space: they join two moving points. */
  readonly light = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly rotor: THREE.Mesh;
  private readonly tailRotor: THREE.Mesh;
  private readonly blurMat: THREE.MeshBasicMaterial;
  private readonly cone: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly pool: THREE.Mesh;
  private readonly lampHead = new THREE.Group();
  private readonly redMat: THREE.MeshStandardMaterial;
  private readonly blueMat: THREE.MeshStandardMaterial;
  private readonly lampMat: THREE.MeshStandardMaterial;
  private readonly from = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private readonly last = new THREE.Vector3(NaN, 0, 0);
  private readonly vel = new THREE.Vector3();
  private readonly target = new THREE.Vector3(NaN, 0, 0);
  private bank = 0;
  private nose = 0;
  private spin = 0;

  constructor(kit: EntityKit) {
    const { lib } = kit;
    const geo = kit.heli();
    const add = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D, cast = true): THREE.Mesh => {
      const mesh = new THREE.Mesh(g, m);
      mesh.castShadow = cast;
      mesh.receiveShadow = cast;
      parent.add(mesh);
      return mesh;
    };
    this.root.add(this.body);
    add(geo.shell, lib.painted(0.3, 0.25), this.body);
    add(geo.trim, lib.painted(0.5, 0.35), this.body);
    add(geo.glass, lib.glass(0x16303e, 0.42, 1), this.body, false).renderOrder = 2;
    this.rotor = add(geo.rotor, lib.painted(0.55, 0.3), this.body);
    this.rotor.position.set(0, 1.82, 0.1);
    this.tailRotor = add(geo.tailRotor, lib.painted(0.55, 0.3), this.body);
    this.tailRotor.position.set(0.12, 1.1, 5.72);
    // Blade shimmer: two faint discs sell the speed the individual blades cannot
    this.blurMat = new THREE.MeshBasicMaterial({ color: 0x1a1e24, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide });
    const disc = add(kit.geo('rotor-disc', () => new THREE.RingGeometry(0.6, 4.8, 64).rotateX(-Math.PI / 2)), this.blurMat, this.body, false);
    disc.position.copy(this.rotor.position).y += 0.03;
    const small = add(kit.geo('tail-disc', () => new THREE.CircleGeometry(0.76, 32).rotateY(Math.PI / 2)), this.blurMat, this.body, false);
    small.position.copy(this.tailRotor.position).x += 0.06;

    for (const s of [-1, 1]) {
      const word = new THREE.Mesh(
        kit.geo('heli-police', () => new THREE.PlaneGeometry(1.9, 0.36)),
        lib.sign('POLICE', { width: 1.9, height: 0.36, background: '#16243c', color: '#ffffff', emissive: 0.7 })
      );
      word.position.set(s * 0.986, -0.36, 0.1);
      word.rotation.set(-0.06, (s * Math.PI) / 2, 0, 'YXZ');
      const small2 = new THREE.Mesh(
        kit.geo('heli-unit', () => new THREE.PlaneGeometry(1.5, 0.2)),
        lib.sign('AIR SUPPORT 1', { width: 1.5, height: 0.2, background: '#16243c', color: '#f6c445', emissive: 0.6 })
      );
      small2.position.set(s * 0.31, 0.42, 3.05);
      small2.rotation.set(0, (s * Math.PI) / 2 - s * -0.045, 0, 'YXZ');
      this.body.add(word, small2);
    }

    this.redMat = new THREE.MeshStandardMaterial({ color: 0x5c0a10, emissive: 0xff0020, emissiveIntensity: 0.2, roughness: 0.2 });
    this.blueMat = new THREE.MeshStandardMaterial({ color: 0x0a1c5c, emissive: 0x1c50ff, emissiveIntensity: 0.2, roughness: 0.2 });
    const beacon = (): THREE.BufferGeometry => kit.geo('heli-beacon', () => new THREE.SphereGeometry(0.11, 16, 12));
    for (const [x, y, z, m] of [[-0.62, -0.96, 0.4, this.redMat], [0.62, -0.96, 0.4, this.blueMat], [0, 1.84, 6.0, this.redMat], [0, 1.34, 1.1, this.blueMat]] as const) {
      add(beacon(), m, this.body, false).position.set(x, y, z);
    }

    this.lampMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xe8f4ff, emissiveIntensity: 12 });
    this.lampHead.position.copy(LAMP);
    add(kit.geo('search-can', () => new THREE.CylinderGeometry(0.15, 0.21, 0.36, 24, 1, true).rotateX(Math.PI / 2)), lib.painted(0.5, 0.4), this.lampHead, false);
    add(kit.geo('search-lens', () => new THREE.CircleGeometry(0.19, 28).rotateY(Math.PI).translate(0, 0, -0.17)), this.lampMat, this.lampHead, false);
    this.body.add(this.lampHead);

    // Unit cone: apex ring at the origin, opening towards -Z
    this.cone = new THREE.Mesh(
      kit.geo('search-cone', () => new THREE.CylinderGeometry(0.045, 1, 1, 64, 24, true).rotateX(Math.PI / 2).translate(0, 0, -0.5)),
      searchlightMaterial()
    );
    this.cone.renderOrder = 6;
    this.cone.frustumCulled = false;
    this.pool = new THREE.Mesh(kit.geo('search-pool', () => new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2)), lib.lightPool(0xdcebff, 0.85));
    this.pool.renderOrder = 3;
    this.light.add(this.cone, this.pool);
  }

  update(h: HelicopterState | null, t: number, dt: number, night: number): void {
    const on = h !== null && h.active && activeMap === 'city';
    this.root.visible = this.light.visible = on;
    if (!on || !h) {
      this.last.x = this.target.x = NaN;
      return;
    }
    const { pos } = h;
    if (Number.isNaN(this.last.x)) {
      this.last.set(pos.x, pos.y, pos.z);
      this.vel.set(0, 0, 0);
    }
    if (dt > 0) {
      const k = 1 - Math.exp(-3 * dt);
      this.vel.x += ((pos.x - this.last.x) / dt - this.vel.x) * k;
      this.vel.z += ((pos.z - this.last.z) / dt - this.vel.z) * k;
    }
    this.last.set(pos.x, pos.y, pos.z);
    // Tilt into the direction of travel, whichever way the nose points
    const sin = Math.sin(h.yaw);
    const cos = Math.cos(h.yaw);
    const ahead = -this.vel.x * sin - this.vel.z * cos;
    const aside = this.vel.x * cos - this.vel.z * sin;
    this.nose = damp(this.nose, THREE.MathUtils.clamp(-ahead * 0.016, -0.24, 0.24) - 0.05, 3, dt);
    this.bank = damp(this.bank, THREE.MathUtils.clamp(-aside * 0.018, -0.3, 0.3), 3, dt);
    this.root.position.set(pos.x, pos.y + Math.sin(t * 1.3) * 0.12, pos.z);
    this.root.rotation.y = h.yaw;
    this.body.rotation.set(this.nose, 0, this.bank + Math.sin(t * 0.9) * 0.012);
    this.rotor.rotation.y = h.rotorAngle;
    this.spin = (this.spin + dt * 61) % (Math.PI * 2);
    this.tailRotor.rotation.x = this.spin;
    const red = (t * 1.9) % 1 < 0.5;
    const pop = Math.sin(t * 46) > -0.2 ? 1 : 0.2;
    this.redMat.emissiveIntensity = red ? 7 * pop : 0.2;
    this.blueMat.emissiveIntensity = red ? 0.2 : 13 * pop;

    const aim = h.spotlightTarget;
    if (Number.isNaN(this.target.x)) this.target.set(aim.x, 0, aim.z);
    this.target.set(aim.x, groundAt(aim.x, aim.z), aim.z);
    this.to.copy(this.target);
    this.body.updateWorldMatrix(true, true);
    this.lampHead.lookAt(this.to);
    this.lampHead.rotateY(Math.PI);
    this.lampHead.getWorldPosition(this.from);
    const len = this.from.distanceTo(this.to);
    this.cone.position.copy(this.from);
    // Mesh.lookAt points local +Z at the target; the shaft opens along -Z
    this.cone.lookAt(2 * this.from.x - this.to.x, 2 * this.from.y - this.to.y, 2 * this.from.z - this.to.z);
    this.cone.scale.set(SPOT_RADIUS, SPOT_RADIUS, len);
    const u = this.cone.material.uniforms;
    u.uTime.value = t;
    u.uPower.value = (0.2 + night * 0.2) * (0.96 + Math.sin(t * 23) * 0.04);
    // Slanted beam, stretched pool
    const slant = Math.hypot(this.to.x - this.from.x, this.to.z - this.from.z);
    const drop = Math.max(1, this.from.y - this.to.y);
    this.pool.position.copy(this.to).y += 0.09;
    this.pool.rotation.y = Math.atan2(this.to.x - this.from.x, this.to.z - this.from.z);
    this.pool.scale.set(SPOT_RADIUS * 1.28, 1, SPOT_RADIUS * 1.28 * Math.min(2.2, Math.hypot(slant, drop) / drop));
  }

  dispose(): void {
    this.cone.material.dispose();
    this.blurMat.dispose();
    this.redMat.dispose();
    this.blueMat.dispose();
    this.lampMat.dispose();
  }
}

/* ------------------------------------------------------------------ */
/* Geometry kit shared between instances                               */
/* ------------------------------------------------------------------ */

class EntityKit {
  private readonly humans = new Map<string, HumanGeometry>();
  private readonly geos = new Map<string, THREE.BufferGeometry>();
  private readonly vehicles = new Map<CarStyle, VehicleGeometry>();
  private heroParts: HeroParts | null = null;
  private bikeGeo: ReturnType<EntityKit['makeBike']> | null = null;
  private tankGeo: TankGeometry | null = null;
  private heliGeo: HeliGeometry | null = null;

  constructor(readonly lib: MaterialLibrary) {}

  human(look: HumanLook): HumanGeometry {
    let g = this.humans.get(look.key);
    if (!g) {
      g = buildHumanGeometry(look);
      this.humans.set(look.key, g);
    }
    return g;
  }

  geo(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
    let g = this.geos.get(key);
    if (!g) {
      g = make();
      this.geos.set(key, g);
    }
    return g;
  }

  vehicle(style: CarStyle): VehicleGeometry {
    let g = this.vehicles.get(style);
    if (!g) {
      g = buildVehicleGeometry(style);
      this.vehicles.set(style, g);
    }
    return g;
  }

  private makeBike() {
    return { ...buildBikeBody(), ...buildBikeFork() };
  }
  bike = () => (this.bikeGeo ??= this.makeBike());
  tank = (): TankGeometry => (this.tankGeo ??= buildTank());
  heli = (): HeliGeometry => (this.heliGeo ??= buildHeli());

  /** Contact-shadow decal lying on the ground; the caller parents and moves it. */
  contact(shape: 'blob' | 'chassis', w: number, d: number, opacity: number): THREE.Mesh {
    const geo = this.geo(`contact:${shape}:${w}:${d}`, () => new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2));
    const mesh = new THREE.Mesh(geo, this.lib.contactShadow(shape, opacity));
    mesh.renderOrder = -1;
    mesh.position.y = DECAL_Y;
    return mesh;
  }

  wheel = (kind: WheelKind): THREE.BufferGeometry => this.geo(`wheel:${kind}`, () => (kind === 'steel' ? buildSteelWheel() : buildAlloyWheel(kind)));
  suppressor = (): THREE.BufferGeometry => this.geo('suppressor', buildSuppressor);
  /** The protagonist, built once and shared by the walking figure and the man at the wheel. */
  hero(): HeroParts {
    return (this.heroParts ??= buildHero(this));
  }
  weapon = (id: GunId): THREE.BufferGeometry => this.geo(id, { pistol: buildPistol, smg: buildSmg, shotgun: buildShotgun, rifle: buildRifle }[id]);

  /** Whole figure welded into one mesh, mid-stride, for people too far off to see their legs move. */
  statue(look: HumanLook): THREE.BufferGeometry {
    return this.geo(`far:${look.key}`, () => {
      const g = this.human(look);
      const limb = (src: THREE.BufferGeometry, x: number, y: number, rx = 0): THREE.BufferGeometry => src.clone().rotateX(rx).translate(x, y, 0);
      const swung = (src: THREE.BufferGeometry, x: number, y: number, rx: number, drop: number): THREE.BufferGeometry => src.clone().translate(0, -drop, 0).rotateX(rx).translate(x, y, 0);
      const parts = [limb(g.torso, 0, HIP_Y), limb(g.head, 0, HIP_Y + 0.57)];
      const wide = SHOULDER * (look.build?.trunk ?? 1);
      for (const s of [-1, 1]) {
        const shoulder = HIP_Y + SHOULDER_Y - 0.02;
        parts.push(swung(g.upperArm, s * wide, shoulder, -s * 0.22, 0), swung(g.foreArm, s * wide, shoulder, -s * 0.22, UPPER_ARM));
        parts.push(swung(g.thigh, s * 0.1, HIP_Y - 0.02, s * 0.2, 0), swung(g.shin, s * 0.1, HIP_Y - 0.02, s * 0.2, THIGH));
      }
      const merged = mergeGeometries(parts, false);
      parts.forEach((x) => x.dispose());
      return merged;
    });
  }

  dispose(): void {
    for (const h of this.humans.values()) Object.values(h).forEach((g: THREE.BufferGeometry) => g.dispose());
    for (const g of this.geos.values()) g.dispose();
    for (const v of this.vehicles.values()) Object.values(v).forEach((g: THREE.BufferGeometry | undefined) => g?.dispose());
    for (const set of [this.bikeGeo, this.tankGeo, this.heliGeo]) for (const g of Object.values(set ?? {}) as THREE.BufferGeometry[]) g.dispose();
    this.bikeGeo = this.tankGeo = this.heliGeo = null;
    this.humans.clear();
    this.geos.clear();
    this.heroParts = null;
    this.vehicles.clear();
  }
}

/* ------------------------------------------------------------------ */
/* Player                                                              */
/* ------------------------------------------------------------------ */

/** Seconds each blow lasts in the simulation. */
const BLOW = { player: { punch: 0.38, kick: 0.62 }, npc: { punch: 0.25, kick: 0.5, hurt: 0.22 } } as const;

/**
 * Anyone sitting at a pachislot: on the stool left of centre, left hand on the start lever, right hand going from
 * stop to stop, up to the slot for medals and across to the red button to cash the credits.
 */
class PachislotHands {
  private readonly spot = new THREE.Vector3();
  private readonly lift = new THREE.Vector3();
  private machine = '';
  private credit = 0;
  /** 1 as a medal goes in, running down. */
  private insert = 0;
  private reachOver = 0;

  pose(rig: HumanRig, m: JugglerMachineState, k: number, cheering: boolean, t: number, dt: number): void {
    if (this.machine !== m.id) {
      this.machine = m.id;
      this.credit = m.credit;
      this.insert = 0;
    }
    if (m.credit > this.credit && m.phase === 'idle') this.insert = 1;
    this.credit = m.credit;
    this.insert = Math.max(0, this.insert - dt * 2.6);

    const at = m.pos;
    const pull = clamp01(m.leverPull);
    const pressed = m.buttonPress.findIndex((b) => b > 0.05);
    const next = m.reelSpinning.indexOf(true);
    const ejecting = m.ejectButtonPress > 0.02;
    const root = rig.root.position;
    root.x += (at.x + JUGGLER_SEAT.z - root.x) * k;
    // The slot is on the far side: the whole body slides over with the arm
    root.z += (at.z - JUGGLER_SEAT.x - 0.15 * clamp01((this.reachOver - 0.85) / 0.15) - root.z) * k;
    this.reachOver = damp(this.reachOver, this.insert > 0.1 ? 1 : pressed >= 0 ? 0.35 + pressed * 0.25 : next >= 0 ? 0.35 : 0, 14, dt);
    rig.sit(JUGGLER_SEAT.h + 0.1, k, 0.17);
    rig.hips.rotation.set(-(0.4 + pull * 0.05) * k, 0, -0.1 * this.reachOver * k);
    rig.head.rotation.set((0.16 + Math.sin(t * 0.9) * 0.015) * k, -0.14 * k, 0);

    if (cheering) {
      const beat = Math.sin(t * 11);
      rig.hips.rotation.x = -0.2 * k;
      rig.poseArm(rig.shoulderL, rig.elbowL, 0.85 + beat * 0.14, -0.1, -0.35, 1.9 - beat * 0.2, dt, 22);
      rig.reach('R', jugglerStopButton(at, 2, 0, this.spot).add(this.lift.set(0.06, 0, 0)), dt, 16);
      return;
    }
    // The palm takes the ball and rides it down; between games it rests on the edge of the deck
    if (ejecting) rig.reach('L', jugglerEjectButton(at, this.spot), dt, 34);
    else if (pull > 0.02) rig.reach('L', jugglerLeverKnob(at, pull, this.spot).add(this.lift.set(0.01, 0.02 * (1 - pull), 0)), dt, 40);
    else rig.reach('L', jugglerLeverKnob(at, 0, this.spot).add(this.lift.set(0.03, -0.035, 0.015)), dt, 14);
    if (this.insert > 0.1) {
      rig.reach('R', jugglerInlet(at, this.spot).add(this.lift.set(0.035 * (1 - this.insert), 0.015, 0)), dt, 30);
      return;
    }
    const i = pressed >= 0 ? pressed : next >= 0 ? next : 2;
    jugglerStopButton(at, i, pressed >= 0 ? clamp01(m.buttonPress[pressed]) : 0, this.spot).x += pressed >= 0 ? 0.015 : next >= 0 ? 0.05 : 0.09;
    if (pressed < 0) this.spot.y -= 0.03;
    rig.reach('R', this.spot, dt, pressed >= 0 ? 44 : 20);
  }
}

/** Medal box in the arms: mouth size, and where its floor sits in front of the pelvis. */
const CARRY = { w: 0.54, h: 0.16, d: 0.31, y: 0.12, z: -0.37, stack: 0.09 } as const;

class PlayerView {
  readonly rig: HumanRig;
  private readonly carried = new THREE.Group();
  private readonly boxes: Dolubako[];
  private readonly hair: THREE.Mesh[];
  private readonly mask: THREE.Mesh[];
  private readonly bag: THREE.Group;
  private readonly guns = new Map<GunId, THREE.Mesh>();
  private readonly suppressor: THREE.Mesh;
  private readonly muzzle = new THREE.Object3D();
  private bagScale = 0;
  private recoil = 0;
  /** Casino gesture being played and the seconds since it began. */
  private act: CasinoState['playerAction'] = 'idle';
  private actTime = 0;
  /** How far the body has stepped up to the table, 0..1. */
  private stepIn = 0;
  private readonly spot = new THREE.Vector3();
  private readonly pachislot = new PachislotHands();
  private lastHp = 0;
  /** Seconds left of a flinch. */
  private sting = 0;

  constructor(kit: EntityKit) {
    const hero = kit.hero();
    this.rig = new HumanRig(kit, hero);
    this.hair = dress(this.rig.head, hero.hair);
    this.mask = dress(this.rig.head, hero.mask);

    this.bag = new THREE.Group();
    this.bag.position.set(0, 0.32, 0.17);
    const bagMesh = new THREE.Mesh(kit.geo('duffel', () => {
      const pb = new PartBuilder();
      const canvas = 0x4e5b3c;
      pb.capsule(canvas, 0, 0, 0.17, 0.17, 0.36, { rz: Math.PI / 2 });
      for (const s of [-1, 1]) {
        pb.cyl(0x2c3324, s * 0.13, 0, 0.17, 0.177, 0.177, 0.045, 16, { rz: Math.PI / 2 });
        pb.add(new THREE.TorusGeometry(0.09, 0.012, 6, 14, Math.PI), 0x2c3324, s * 0.02, 0.15, 0.17, { ry: Math.PI / 2 });
      }
      pb.box(0xd8b25a, 0, 0.172, 0.17, 0.44, 0.012, 0.018);
      pb.box(0x7fc58a, 0.05, 0.165, 0.2, 0.15, 0.05, 0.08, { rx: 0.4, rz: 0.2 });
      pb.box(0x7fc58a, -0.1, 0.165, 0.16, 0.13, 0.05, 0.08, { rx: -0.3, rz: -0.25 });
      pb.sphere(0xf3efe2, 0, 0.01, 0.33, 0.055, 1, 1, 0.35, 12);
      // Zip pull, end-panel piping and webbing stitched right round
      pb.box(0xf0d48a, 0.2, 0.185, 0.17, 0.03, 0.008, 0.012, { rz: -0.5 });
      for (const s of [-1, 1]) {
        pb.add(new THREE.TorusGeometry(0.172, 0.006, 8, 32), 0x2c3324, s * 0.185, 0, 0.17, { ry: Math.PI / 2 });
        for (const o of [-0.026, 0.026]) pb.add(new THREE.TorusGeometry(0.1745, 0.0022, 6, 32), 0x8b9570, s * 0.13 + o, 0, 0.17, { ry: Math.PI / 2 });
      }
      return pb.build();
    }), kit.lib.cloth(0.9));
    this.bag.add(bagMesh);
    this.rig.hips.add(this.bag);
    bagMesh.castShadow = true;

    const gunMat = kit.lib.painted(0.4, 0.5);
    for (const id of GUNS) {
      const gun = new THREE.Mesh(kit.weapon(id), gunMat);
      gun.castShadow = true;
      this.guns.set(id, gun);
      this.rig.hand.add(gun);
    }
    this.suppressor = new THREE.Mesh(kit.suppressor(), gunMat);
    this.suppressor.castShadow = true;
    this.rig.hand.add(this.suppressor, this.muzzle);

    // The fullest two boxes show, one nested in the other; more would hide the man behind them
    this.boxes = [0, 1].map((i) => {
      const box = new Dolubako(kit.lib, CARRY.w, CARRY.h, CARRY.d, 0.07);
      box.root.position.y = i * CARRY.stack;
      this.carried.add(box.root);
      return box;
    });
    this.carried.visible = false;
    this.rig.hips.add(this.carried);
  }

  /** Both arms under the grips; with a gun drawn or fists flying the box rides on the left hip instead. */
  private carry(p: PlayerState, swing: number, t: number, dt: number): void {
    const medals = p.dolubakoItems.map((b) => b.medals).sort((a, b) => b - a);
    this.carried.visible = medals.length > 0;
    if (!this.carried.visible) return;
    if (activeMap !== 'casino') shimmerMedals(t);
    // The fuller one on top, where its medals can be seen
    const order = medals.length > 1 ? [medals[1], medals[0]] : medals;
    this.boxes.forEach((box, i) => {
      box.root.visible = i < order.length;
      if (box.root.visible) box.show(order[i], dt);
    });
    const busy = (p.equippedWeapon !== 'none' && activeMap !== 'casino') || p.meleeAnim !== 'none' || p.activeBrawlNpcId !== null;
    const lean = this.rig.hips.rotation.x;
    if (busy) {
      this.carried.position.set(-0.36, 0.06, -0.03);
      this.carried.rotation.set(-lean, Math.PI / 2, 0);
      if (p.meleeAnim === 'none') this.rig.reach('L', this.carried.localToWorld(this.spot.set(0, 0.03, -CARRY.d * 0.42)), dt, 26);
      return;
    }
    this.carried.position.set(0, CARRY.y + Math.abs(swing) * 0.012, CARRY.z);
    // Level whatever the torso does, or the heap would be all over the floor
    this.carried.rotation.set(-lean + 0.05, 0, swing * 0.02);
    this.rig.hips.updateWorldMatrix(true, false);
    this.carried.updateWorldMatrix(false, false);
    for (const [side, s] of [['L', -1], ['R', 1]] as const) this.rig.reach(side, this.carried.localToWorld(this.spot.set(s * (CARRY.w / 2 + 0.035), CARRY.h * 0.62, 0.035)), dt, 30);
  }

  kick(): void {
    this.recoil = 1;
  }

  muzzleWorld(out: THREE.Vector3): THREE.Vector3 {
    this.rig.root.updateWorldMatrix(true, true);
    return this.muzzle.getWorldPosition(out);
  }

  /** Table manners: pull the lever, push chips forward, cheer or shrug. Overrides arms, hips and head. */
  private gamble(p: PlayerState, c: CasinoState, t: number, dt: number): void {
    const rig = this.rig;
    const machine = c.jugglerMachines.find((m) => m.id === c.activeJugglerId);
    if (machine) {
      this.act = c.playerAction;
      this.stepIn = damp(this.stepIn, 1, 9, dt);
      this.pachislot.pose(rig, machine, this.stepIn, c.playerAction === 'celebrate', t, dt);
      return;
    }
    if (c.playerAction !== this.act) {
      this.act = c.playerAction;
      this.actTime = 0;
    }
    this.actTime += dt;
    const breathe = Math.sin(t * 1.6) * 0.015;
    const pulling = c.playerAction === 'pull_lever';
    const placing = c.playerAction === 'place_chips';
    // Out and back once, whatever the frame rate
    const push = placing ? Math.sin(clamp01(this.actTime / 0.55) * Math.PI) : 0;
    this.stepIn = damp(this.stepIn, pulling ? 1 : placing ? 0.4 + push * 0.6 : 0, pulling || placing ? 20 : 7, dt);
    const k = this.stepIn;
    const slots = c.activeGame === 'slots';
    const fx = -Math.sin(p.yaw);
    const fz = -Math.cos(p.yaw);
    // Stand a little aside so reels and wheel stay in view; the lever is on the cabinet's south flank, to the left
    const side = slots ? 0.32 - 0.6 * k : c.activeGame === 'roulette' ? 0.3 : -0.18;
    const ahead = (slots ? 0.42 : 0.4) * k;
    rig.root.position.x += fx * ahead - fz * side;
    rig.root.position.z += fz * ahead + fx * side;
    rig.hips.rotation.x = -(0.05 + k * (slots ? 0.12 + c.slotsLeverPull * 0.22 : 0.38));
    rig.hips.rotation.z = 0;
    rig.head.rotation.set(-0.08 + k * 0.1, 0, 0);
    rig.hips.position.y = HIP_Y;
    switch (c.playerAction) {
      case 'pull_lever':
        rig.reach('L', slotLeverKnob(c.slotsLeverPull, this.spot), dt, 34);
        rig.poseArm(rig.shoulderR, rig.elbowR, -0.15, 0, 0.22, 0.55, dt);
        break;
      case 'place_chips':
        if (c.activeGame === 'roulette') rouletteChipSpot(c.rouletteBetType ?? 'red', this.spot).setY(1.12);
        else this.spot.copy(CASINO_SPOTS.bjBet);
        rig.reach('R', this.spot, dt, 24);
        rig.poseArm(rig.shoulderL, rig.elbowL, 0.35, -0.2, -0.12, 0.7, dt);
        break;
      case 'celebrate': {
        // Fist pumps with a bounce, off hand punching along half a beat behind
        const beat = Math.sin(this.actTime * 13);
        rig.poseArm(rig.shoulderR, rig.elbowR, 2.55 + beat * 0.3, 0, 0.22, 0.75 - beat * 0.55, dt, 24);
        rig.poseArm(rig.shoulderL, rig.elbowL, 0.25 - beat * 0.15, 0, -0.35, 1.3 + beat * 0.2, dt, 20);
        rig.root.position.y += Math.abs(Math.sin(this.actTime * 6.5)) * 0.07;
        rig.head.rotation.x = 0.14;
        break;
      }
      case 'shrug': {
        const rise = Math.sin(clamp01(this.actTime / 1.1) * Math.PI);
        rig.poseArm(rig.shoulderR, rig.elbowR, 0.2 + rise * 0.18, -rise * 0.75, 0.18 + rise * 0.22, 0.3 + rise * 1.15, dt, 12);
        rig.poseArm(rig.shoulderL, rig.elbowL, 0.2 + rise * 0.18, rise * 0.75, -0.18 - rise * 0.22, 0.3 + rise * 1.15, dt, 12);
        rig.head.rotation.set(-0.24 * rise, Math.sin(this.actTime * 8) * 0.3 * rise, 0.08 * rise);
        rig.hips.position.y = HIP_Y - 0.02 * rise;
        break;
      }
      default:
        rig.poseArm(rig.shoulderL, rig.elbowL, 0.12, 0, -0.12 - breathe, 0.42, dt, 9);
        rig.poseArm(rig.shoulderR, rig.elbowR, 0.12, 0, 0.12 + breathe, 0.42, dt, 9);
    }
  }

  private fight(p: PlayerState, t: number, dt: number): void {
    const brawling = p.activeBrawlNpcId !== null;
    if (brawling && p.hp < this.lastHp) this.sting = BLOW.npc.hurt;
    this.lastHp = p.hp;
    this.sting = Math.max(0, this.sting - dt);
    const armed = p.equippedWeapon !== 'none' && activeMap !== 'casino';
    if (p.meleeAnim !== 'none') this.rig.strike(p.meleeAnim, 1 - clamp01(p.meleeAnimTimer / BLOW.player[p.meleeAnim]), dt);
    else if (this.sting > 0) this.rig.strike('hurt', 1 - this.sting / BLOW.npc.hurt, dt);
    else if (brawling && !armed) this.rig.guard(t, dt);
  }

  update(p: PlayerState, casino: CasinoState | null, visible: boolean, t: number, dt: number): void {
    this.rig.root.visible = visible;
    this.rig.head.rotation.y = this.rig.head.rotation.z = 0;
    const swing = this.rig.locomote(p.pos.x, p.pos.y, p.pos.z, p.yaw, p.moveSpeedRatio, p.isCrouching, !p.grounded, dt);
    for (const m of this.mask) m.visible = p.isMasked;
    for (const m of this.hair) m.visible = !p.isMasked;
    this.recoil = damp(this.recoil, 0, 16, dt);

    const armed = p.equippedWeapon !== 'none';
    // Guns stay holstered anywhere in the casino
    const drawn = armed && activeMap !== 'casino';
    for (const [id, gun] of this.guns) gun.visible = drawn && p.equippedWeapon === id;
    this.suppressor.visible = drawn && p.suppressorAttached;
    this.suppressor.position.set(0, BORE_Y[p.equippedWeapon], MUZZLE_Z[p.equippedWeapon]);
    this.muzzle.position.set(0, BORE_Y[p.equippedWeapon], muzzleOffset(p.equippedWeapon, p.suppressorAttached));
    const reloading = drawn && p.weaponState.reloading;
    if (casino) {
      this.gamble(p, casino, t, dt);
    } else if (reloading) {
      this.rig.poseArm(this.rig.shoulderR, this.rig.elbowR, 0.7, 0.25, 0.05, 1.05, dt);
      this.rig.poseArm(this.rig.shoulderL, this.rig.elbowL, 0.75 + Math.sin(p.weaponState.reloadProgress * Math.PI * 2) * 0.35, -0.5, 0, 1.1, dt);
    } else if (drawn && (p.isAiming || this.recoil > 0.06)) {
      this.rig.aimArms(p.pitch + this.recoil * 0.22, p.equippedWeapon !== 'pistol', dt);
    } else if (drawn && p.isMasked) {
      // Low-ready carry once the heist is on
      this.rig.poseArm(this.rig.shoulderR, this.rig.elbowR, 0.42 + swing * 0.3, 0.12, 0.08, 0.85, dt);
      this.rig.poseArm(this.rig.shoulderL, this.rig.elbowL, 0.5 - swing * 0.3, -0.45, 0, 1.0, dt);
    } else {
      this.rig.relaxArms(swing, dt, Math.sin(t * 1.6) * 0.015);
    }
    if (!casino?.activeJugglerId) this.rig.legL.rotation.z = this.rig.legR.rotation.z = 0;
    if (casino) this.carried.visible = false;
    else {
      this.carry(p, swing, t, dt);
      this.fight(p, t, dt);
    }
    if (!casino) {
      this.act = 'idle';
      this.stepIn = 0;
      this.rig.head.rotation.x += clampPitch(p.pitch) * 0.6;
    }

    const load = p.lootWeight > 0 ? 0.62 + 0.75 * Math.sqrt(clamp01(p.lootWeight / 140)) : 0;
    this.bagScale = damp(this.bagScale, load, 9, dt);
    this.bag.visible = this.bagScale > 0.05 && !casino?.activeJugglerId;
    this.bag.scale.set(this.bagScale, this.bagScale, this.bagScale * (0.85 + this.bagScale * 0.2));
    this.bag.rotation.z = 0.16 + swing * 0.12;
  }
}

function clampPitch(p: number): number {
  return Math.max(-0.7, Math.min(0.7, p));
}

/** Camera-space weapon shown in first person. */
class ViewModel {
  readonly root = new THREE.Group();
  private readonly guns = new Map<GunId, THREE.Group>();
  private readonly suppressor: THREE.Mesh;
  private readonly flash: THREE.Mesh;
  private readonly flashMat: THREE.MeshBasicMaterial;
  private readonly muzzle = new THREE.Object3D();
  private recoil = 0;
  private flashTime = 0;
  private bob = 0;
  private sway = new THREE.Vector2();
  private lastYaw = 0;
  private lastPitch = 0;
  private aim = 0;

  constructor(kit: EntityKit) {
    const gunMat = kit.lib.painted(0.36, 0.55);
    const skin = kit.lib.heroSkin();
    const geo = (key: string, fn: (pb: PartBuilder) => void): THREE.BufferGeometry => kit.geo(key, () => {
      const pb = new PartBuilder();
      fn(pb);
      return pb.build();
    });
    // The same forearms the street sees, upside down in the frame: wrist at the gun, elbow towards the lens
    const fore = kit.geo('viewarm', () => limb({ ...FOREARM, y1: 0.46, rx: [...FOREARM.rx, [0.16, 0.05], [0.46, 0.062]], rz: [...FOREARM.rz, [0.16, 0.055], [0.46, 0.066]] }, 36, 60));
    const watch = geo('viewwatch', (pb) => heroWatch(pb, -0.168, -1));
    const build = (id: GunId): THREE.Group => {
      const g = new THREE.Group();
      const [ly, lz] = HANDLING[id].hand;
      const hands = new THREE.Mesh(geo(`viewhands:${id}`, (pb) => {
        const c = 0xffffff;
        // Firing hand: palm behind the grip, three fingers round it, index along the guard
        pb.capsule(c, 0.006, -0.05, 0.03, 0.0315, 0.05, { rx: -0.25 });
        pb.capsule(c, -0.02, -0.03, -0.02, 0.0098, 0.045, { rx: 1.4 });
        pb.capsule(c, 0.014, -0.022, 0.012, 0.0115, 0.042, { rx: 1.1, rz: 0.25 });
        for (let i = 0; i < 3; i++) {
          pb.capsule(c, -0.014, -0.038 - i * 0.0205, -0.012 + i * 0.004, 0.0098, 0.032, { rz: Math.PI / 2 - 0.2 });
          pb.sphere(c, 0.007, -0.04 - i * 0.0205, -0.013 + i * 0.004, 0.0104, 1, 1, 1, 10);
        }
        // Support hand under the fore-end
        pb.capsule(c, -0.022, ly - 0.002, lz, 0.033, 0.044, { rx: 0.4, rz: 0.7 });
        for (let i = 0; i < 4; i++) {
          pb.capsule(c, 0.012, ly + 0.012, lz - 0.034 + i * 0.0215, 0.0096, 0.03, { rz: 0.9 });
          pb.capsule(c, 0.0245, ly + 0.03, lz - 0.034 + i * 0.0215, 0.0088, 0.014, { rz: 0.15 });
          pb.sphere(c, -0.05, ly + 0.012, lz - 0.034 + i * 0.0215, 0.0092, 1, 0.8, 1, 10);
        }
        pb.capsule(c, -0.04, ly + 0.03, lz - 0.014, 0.0108, 0.034, { rx: 1.25, rz: 0.1 });
      }), skin);
      const nails = new THREE.Mesh(geo(`viewnails:${id}`, (pb) => {
        for (let i = 0; i < 4; i++) pb.sphere(0xe9c3ac, 0.0295, ly + 0.041, lz - 0.034 + i * 0.0215, 0.0062, 0.55, 1, 0.9, 10);
        pb.sphere(0xe9c3ac, -0.0445, ly + 0.0415, lz - 0.036, 0.0072, 0.8, 0.4, 1.1, 10);
      }), kit.lib.painted(0.4, 0));
      // Each limb points from its hand down and back to the elbow
      const arm = (side: number, x: number, y: number, z: number, rz: number): THREE.Group => {
        const a = new THREE.Group();
        a.rotation.set(1.94, 0, rz);
        a.position.set(x, y, z);
        const turn = new THREE.Group();
        // Back of the wrist up, where a watch is read
        turn.rotation.y = side < 0 ? -1.15 : 1.2;
        turn.add(new THREE.Mesh(fore, skin));
        if (side < 0) turn.add(new THREE.Mesh(watch, kit.lib.painted(0.34, 0.35)));
        a.add(turn);
        return a;
      };
      g.add(new THREE.Mesh(kit.weapon(id), gunMat), hands, nails, arm(1, 0.07, -0.13, 0.23, -0.3), arm(-1, -0.125, ly - 0.085, lz + 0.205, 0.42));
      return g;
    };
    for (const id of GUNS) {
      const g = build(id);
      this.guns.set(id, g);
      this.root.add(g);
    }
    this.flashMat = new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const star = new THREE.CircleGeometry(0.09, 10);
    const pos = star.getAttribute('position');
    for (let i = 1; i < pos.count; i++) if (i % 2) pos.setXY(i, pos.getX(i) * 0.35, pos.getY(i) * 0.35);
    this.flash = new THREE.Mesh(star, this.flashMat);
    this.suppressor = new THREE.Mesh(kit.suppressor(), gunMat);
    this.root.add(this.suppressor, this.flash, this.muzzle);
    this.root.visible = false;
  }

  kick(weapon: WeaponId, suppressed: boolean): void {
    this.recoil = Math.min(1.5, this.recoil + (weapon === 'none' ? 1 : HANDLING[weapon].kick) * (suppressed ? 0.75 : 1));
    this.flashTime = 0.045;
    this.flash.scale.setScalar(suppressed ? 0.28 : weapon === 'shotgun' ? 1.7 : weapon === 'rifle' ? 1.2 : 1);
    this.flash.rotation.z = Math.random() * 6;
  }

  muzzleWorld(out: THREE.Vector3): THREE.Vector3 {
    this.root.updateWorldMatrix(true, true);
    return this.muzzle.getWorldPosition(out);
  }

  update(p: PlayerState, visible: boolean, dt: number, calm: boolean): void {
    this.root.visible = visible && p.equippedWeapon !== 'none';
    for (const [id, gun] of this.guns) gun.visible = p.equippedWeapon === id;
    this.recoil = damp(this.recoil, 0, 13, dt);
    this.flashTime -= dt;
    this.bob += dt * (4 + p.moveSpeedRatio * 9);
    const dYaw = Math.atan2(Math.sin(p.yaw - this.lastYaw), Math.cos(p.yaw - this.lastYaw));
    this.sway.x = damp(this.sway.x, THREE.MathUtils.clamp(dYaw * 0.5, -0.04, 0.04), 10, dt);
    this.sway.y = damp(this.sway.y, THREE.MathUtils.clamp((p.pitch - this.lastPitch) * 0.5, -0.04, 0.04), 10, dt);
    this.lastYaw = p.yaw;
    this.lastPitch = p.pitch;
    this.aim = damp(this.aim, p.isAiming ? 1 : 0, 14, dt);
    const move = calm ? 0 : p.moveSpeedRatio * (1 - this.aim * 0.75);
    const reload = p.weaponState.reloading ? Math.sin(clamp01(p.weaponState.reloadProgress) * Math.PI) : 0;
    const sight = p.equippedWeapon === 'none' ? -0.09 : HANDLING[p.equippedWeapon].sight;
    this.root.position.set(
      THREE.MathUtils.lerp(0.15, 0, this.aim) + this.sway.x + Math.sin(this.bob) * 0.012 * move,
      THREE.MathUtils.lerp(-0.17, sight, this.aim) - this.sway.y + Math.abs(Math.cos(this.bob)) * 0.012 * move - reload * 0.16,
      -0.42 + this.recoil * 0.055
    );
    this.root.rotation.set(this.recoil * 0.1 - reload * 0.6, this.sway.x * 1.5, reload * 0.5);
    this.suppressor.visible = p.suppressorAttached;
    this.suppressor.position.set(0, BORE_Y[p.equippedWeapon], MUZZLE_Z[p.equippedWeapon]);
    const z = muzzleOffset(p.equippedWeapon, p.suppressorAttached) - 0.03;
    this.muzzle.position.set(0, BORE_Y[p.equippedWeapon], z);
    this.flash.position.set(0, BORE_Y[p.equippedWeapon], z);
    this.flashMat.opacity = this.flashTime > 0 ? 1 : 0;
  }

  dispose(): void {
    this.flash.geometry.dispose();
    this.flashMat.dispose();
  }
}

/* ------------------------------------------------------------------ */
/* NPCs                                                                */
/* ------------------------------------------------------------------ */

const NPC_DRAW_DISTANCE = 150;
/** Bystanders matter less than cops: beyond this they become a single welded mesh. */
const NPC_DETAIL_DISTANCE = 46;
const NPC_SHADOW_DISTANCE = 34;

/** White nylon strap around the wrist with a bridge toward the other hand. */
function buildZipCuff(): THREE.BufferGeometry {
  const pb = new PartBuilder();
  const white = 0xfbfbf6;
  pb.cyl(white, 0, 0, 0, 0.064, 0.064, 0.034, 16);
  pb.box(white, 0.075, 0, 0, 0.09, 0.022, 0.024);
  pb.box(0xd5d8da, 0.02, 0, 0.066, 0.04, 0.04, 0.022);
  pb.box(white, 0.03, -0.05, 0.075, 0.014, 0.11, 0.006, { rz: 0.35 });
  return pb.build();
}

/** Drawstring pouch, mouth slack enough to show a heap of medals. Origin at the fist. */
function buildMedalBag(): THREE.BufferGeometry {
  const pb = new PartBuilder();
  const cloth = 0x6a4a2e;
  pb.sphere(cloth, 0, -0.14, 0, 0.088, 1, 1.05, 0.9, 20);
  pb.cyl(cloth, 0, -0.062, 0, 0.066, 0.05, 0.05, 18);
  pb.add(new THREE.TorusGeometry(0.052, 0.007, 8, 22), 0xd9b46a, 0, -0.08, 0, { rx: Math.PI / 2 });
  for (let i = 0; i < 9; i++) pb.cyl(0xf1c04a, Math.cos(i * 2.4) * 0.036, -0.036 + (i % 3) * 0.006, Math.sin(i * 2.4) * 0.036, 0.019, 0.019, 0.005, 14, { rx: (i % 4) * 0.3, rz: (i % 3) * 0.4 });
  for (const s of [-1, 1]) pb.capsule(0xd9b46a, s * 0.03, -0.028, 0, 0.005, 0.07, { rz: s * 0.55 });
  return pb.build();
}

/** Four-pointed spark. */
function buildGlint(): THREE.BufferGeometry {
  const parts = [[0.006, 0.045, 0.006], [0.045, 0.006, 0.006], [0.006, 0.006, 0.045]].map(([x, y, z]) => new THREE.OctahedronGeometry(1).scale(x, y, z));
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

class NpcView {
  readonly rig: HumanRig;
  private readonly gun?: THREE.Mesh;
  private readonly cuffs: THREE.Mesh[] = [];
  private fall = 0;
  private slump = 0;
  private downTime = 0;
  private readonly seed: number;
  private readonly far: THREE.Mesh;
  private lean = 0;
  private readonly spot = new THREE.Vector3();
  private readonly stoop: number;
  private readonly loot: THREE.Group;
  private readonly pachislot = new PachislotHands();
  private sitting = 0;

  constructor(n: NpcState, private readonly kit: EntityKit) {
    const look = lookFor(n);
    this.rig = new HumanRig(kit, plainParts(kit.human(look), kit.lib.painted(0.78, 0), look.build));
    this.far = new THREE.Mesh(undefined, kit.lib.painted(0.78, 0));
    this.far.visible = false;
    this.rig.root.add(this.far);
    this.seed = Math.abs(n.variant) * 1.7;
    if (n.role === 'police' || n.role === 'raider') {
      this.gun = new THREE.Mesh(kit.weapon(n.role === 'raider' ? 'rifle' : 'pistol'), kit.lib.painted(0.4, 0.5));
      this.gun.castShadow = true;
      this.rig.hand.add(this.gun);
    }
    for (const [elbow, s] of [[this.rig.elbowL, 1], [this.rig.elbowR, -1]] as const) {
      const cuff = new THREE.Mesh(kit.geo('zip-cuff', buildZipCuff), kit.lib.painted(0.45, 0));
      cuff.position.y = -0.2;
      cuff.scale.x = s;
      cuff.visible = false;
      this.cuffs.push(cuff);
      elbow.add(cuff);
    }
    const h = 0.96 + ((Math.abs(n.variant) * 37) % 10) * 0.008;
    const { w, h: tall, stoop } = n.role === 'civilian' ? STATURE[n.archetype] : STATURE.average;
    this.stoop = stoop;
    this.rig.root.scale.set(w, h * tall, w);

    this.loot = new THREE.Group();
    this.loot.position.set(0, -0.27, -0.01);
    this.loot.visible = false;
    this.rig.elbowL.add(this.loot);
  }

  /** Cloth pouch of lifted medals swinging from the left hand, glinting where the gold shows. */
  private carryLoot(held: boolean, t: number): void {
    this.loot.visible = held;
    if (!held) return;
    if (!this.loot.children.length) {
      this.loot.add(new THREE.Mesh(this.kit.geo('medal-bag', buildMedalBag), this.kit.lib.painted(0.5, 0.15)));
      for (const [x, y, z] of [[0.05, -0.05, 0.05], [-0.06, -0.035, -0.03], [0.02, -0.03, -0.06]]) {
        const glint = new THREE.Mesh(this.kit.geo('glint', buildGlint), this.kit.lib.emissive(0xfff0b8, 2.4));
        glint.position.set(x, y, z);
        this.loot.add(glint);
      }
    }
    this.loot.children.forEach((c, i) => {
      if (!i) return;
      const k = Math.max(0, Math.sin(t * 2.3 + this.seed + i * 2.1)) ** 8;
      c.visible = k > 0.03;
      c.scale.setScalar(k);
      c.rotation.set(t * 0.7, t + i, 0);
    });
    // Hangs plumb whatever the arm does
    this.loot.rotation.x = -(this.rig.shoulderL.rotation.x + this.rig.elbowL.rotation.x + this.rig.hips.rotation.x);
  }

  /** Rifle across the chest while moving. */
  private carry(swing: number, dt: number): void {
    this.rig.poseArm(this.rig.shoulderR, this.rig.elbowR, 0.5 + swing * 0.25, 0.25, 0.1, 1.0, dt);
    this.rig.poseArm(this.rig.shoulderL, this.rig.elbowL, 0.75 - swing * 0.2, -0.55, 0, 0.8, dt);
  }

  /** Croupiers at the live tables stand right up against the rail; the shared position keeps them clear of its collider. */
  private stepUp(n: NpcState): void {
    if (n.id === 'dealer_bj') this.rig.root.position.z += 0.52;
    else if (n.id === 'dealer_roulette') {
      this.rig.root.position.x -= 0.55;
      this.rig.root.position.z -= 0.85;
    }
  }

  /** Behind the bar: weight shifting from hip to hip, each with their own habits; whoever is being talked to leans in. */
  private hostess(who: CastId, attending: boolean, t: number, dt: number): void {
    const rig = this.rig;
    const u = t + { reina: 0, miyu: 2.1, karen: 4.4 }[who];
    const pace = who === 'miyu' ? 1.5 : who === 'karen' ? 0.95 : 0.8;
    const sway = Math.sin(u * pace);
    this.lean = damp(this.lean, attending ? 1 : 0, 5, dt);
    const k = this.lean;
    // They work the counter to the north of them, whichever way the spawn was turned
    rig.root.rotation.y = 0;
    rig.root.position.z -= 0.4 + k * 0.12;
    rig.hips.position.x = sway * 0.022;
    rig.hips.rotation.set(-0.03 - k * 0.13 + Math.sin(u * 1.6) * 0.008, sway * 0.06 * (1 - k * 0.5), sway * 0.028);
    rig.legL.rotation.z = -0.02 - sway * 0.02;
    rig.legR.rotation.z = 0.02 - sway * 0.02;
    // Idle glances along the counter, but eyes front for the guest
    const glance = Math.sin(u * 0.43) * 0.34 * (1 - k);
    const nod = Math.max(0, Math.sin(u * 0.9)) ** 10 * 0.12;
    switch (who) {
      case 'miyu': {
        // Hands clasped under the chin, bursting into a little wave now and then
        const wave = Math.max(0, Math.sin(u * 0.55)) ** 12;
        rig.head.rotation.set(0.02 - nod, glance, 0.13 * Math.sin(u * 0.8) + 0.05 * k);
        rig.poseArm(rig.shoulderL, rig.elbowL, 0.62, -0.5, 0, 2.02, dt, 8);
        rig.poseArm(rig.shoulderR, rig.elbowR, 0.62 + wave * 0.5, 0.5 * (1 - wave), wave * 0.5 + Math.sin(t * 11) * 0.16 * wave, 2.02 - wave * 0.15, dt, 12);
        break;
      }
      case 'karen':
        // Polishing a glass in slow circles
        rig.head.rotation.set(-0.1 * (1 - k) - nod, glance * 0.7, -0.06 + sway * 0.03);
        rig.poseArm(rig.shoulderL, rig.elbowL, 0.52, -0.4, 0, 1.42, dt, 8);
        rig.poseArm(rig.shoulderR, rig.elbowR, 0.56 + Math.sin(t * 3.1) * 0.05 * (1 - k), 0.48 + Math.cos(t * 3.1) * 0.06 * (1 - k), 0, 1.5, dt, 8);
        break;
      default:
        // One hand on the counter, the other folded at the waist
        rig.head.rotation.set(-0.02 - nod, glance, 0.06 + sway * 0.03);
        rig.poseArm(rig.shoulderL, rig.elbowL, 0.34, -0.55, 0, 1.25, dt, 8);
        rig.poseArm(rig.shoulderR, rig.elbowR, 0.5 + k * 0.1, 0.05, 0.1, 0.72, dt, 8);
    }
  }

  /** Works the player's own table. Returns false when this dealer has nothing to do. */
  private dealTable(n: NpcState, c: CasinoState, t: number, dt: number): boolean {
    const rig = this.rig;
    const spot = this.spot;
    if (n.id === 'dealer_bj') {
      if (c.bjPhase === 'idle' || c.bjPhase === 'settled' || (c.bjPhase === 'player_turn' && c.bjDealerReach <= 0)) return false;
      const { shoe, bjCards, bjHole } = CASINO_SPOTS;
      // `bjDealerReach` jumps to 1 as a card leaves the shoe and runs down while it flies
      const r = clamp01(c.bjDealerReach);
      if (c.bjPhase === 'dealer_reveal') {
        const k = clamp01(c.bjHoleFlipProgress);
        spot.set(bjHole.x + (k - 0.5) * 0.3, bjHole.y + Math.sin(k * Math.PI) * 0.22, bjHole.z);
      } else if (r > 0) spot.set(bjCards.x, bjCards.y, bjCards.z).lerp(shoe, r * r);
      else spot.set(shoe.x, shoe.y + 0.04, shoe.z);
      const lean = c.bjPhase === 'dealer_reveal' ? 0.24 : r > 0 ? 0.16 + 0.2 * Math.sin(r * Math.PI) : 0.12;
      rig.hips.rotation.x = damp(this.lean, -lean, 14, dt);
      this.lean = rig.hips.rotation.x;
      rig.reach('R', spot, dt, 26);
      rig.poseArm(rig.shoulderL, rig.elbowL, 0.6, -0.3, -0.05, 0.85, dt, 9);
      rig.head.rotation.set(-0.2, r * 0.35, 0);
      return true;
    }
    if (n.id === 'dealer_roulette' && c.roulettePhase !== 'idle') {
      const { wheel } = CASINO_SPOTS;
      const e = c.rouletteElapsedSec;
      const launch = c.roulettePhase === 'spinning' && e < 0.9;
      if (!launch && !(c.roulettePhase === 'spinning' && e < 2.2)) return false;
      if (launch) {
        // One long sweep along the rim sends rotor and ball off
        const a = -0.6 + clamp01(e / 0.7) * 1.7;
        spot.set(wheel.x + Math.cos(a) * 0.95, wheel.y + 0.26, wheel.z + Math.sin(a) * 0.95);
        rig.reach('R', spot, dt, 28);
      } else {
        // "No more bets": a flat palm passed over the layout
        spot.set(20.6, 1.35, -8.2 + Math.sin((e - 0.9) * 4.5) * 0.45);
        rig.reach('L', spot, dt, 14);
        rig.poseArm(rig.shoulderR, rig.elbowR, 0.55, 0.35, 0.05, 0.95, dt, 9);
      }
      if (launch) rig.poseArm(rig.shoulderL, rig.elbowL, 0.55, -0.35, -0.05, 0.95, dt, 9);
      this.lean = damp(this.lean, launch ? -0.32 : -0.08, 12, dt);
      rig.hips.rotation.x = this.lean;
      rig.head.rotation.set(-0.2, launch ? -0.3 : 0.1 + Math.sin(t) * 0.05, 0);
      return true;
    }
    const deal = n.id === 'dealer_poker' ? c.poker.phase !== 'idle' && c.poker.dealAnim
      : n.id === 'dealer_baccarat' && c.baccarat.phase === 'dealing' && c.baccarat.dealAnim;
    if (typeof deal === 'number' && deal < 1) {
      // Draw from the shoe, lay it on the cloth, twice over the deal
      const { shoe, spread } = CARD_TABLES[n.id === 'dealer_poker' ? 'poker' : 'baccarat'];
      const go = 0.5 - 0.5 * Math.cos(deal * Math.PI * 4);
      spot.set(shoe.x, shoe.y, shoe.z).lerp(spread, go);
      spot.y += Math.sin(go * Math.PI) * 0.06;
      this.lean = damp(this.lean, -0.2 - 0.16 * go, 12, dt);
      rig.hips.rotation.x = this.lean;
      rig.reach('R', spot, dt, 26);
      rig.poseArm(rig.shoulderL, rig.elbowL, 0.6, -0.3, -0.05, 0.85, dt, 9);
      rig.head.rotation.set(-0.2, 0.2 * (1 - go), 0);
      return true;
    }
    return false;
  }

  update(n: NpcState, casino: CasinoState | null, machines: readonly JugglerMachineState[], attending: boolean, t: number, dt: number, distance: number): void {
    const rig = this.rig;
    const machine = n.occupiedJugglerId && n.animState === 'seated' ? machines.find((m) => m.id === n.occupiedJugglerId) : undefined;
    const seated = n.seatedInVehicleId !== null || (n.animState === 'seated' && !machine);
    if (seated || distance > NPC_DRAW_DISTANCE) {
      rig.root.visible = false;
      return;
    }
    // A chokehold leaves a sleeper on the floor; only gunfire produces the violent collapse
    const asleep = n.subdued || n.animState === 'subdued';
    const down = !asleep && (!n.alive || n.animState === 'down');
    const bound = !asleep && !down && (n.tied || n.animState === 'tied');
    this.downTime = down ? this.downTime + dt : 0;
    this.fall = damp(this.fall, down ? 1 : 0, 9, dt);
    this.slump = Math.min(asleep ? 1 : 0, this.slump + dt * 1.5);
    const scared = n.animState === 'alarm_call';
    const still = down || asleep || bound;
    const far = n.role === 'civilian' && !still && !machine && distance > NPC_DETAIL_DISTANCE;
    if (far !== this.far.visible) {
      if (far) this.far.geometry = this.kit.statue(lookFor(n));
      this.far.visible = far;
      rig.body.visible = !far;
    }
    rig.castShadows(distance < NPC_SHADOW_DISTANCE);
    const swing = rig.locomote(n.pos.x, n.pos.y, n.pos.z, n.yaw, still ? 0 : n.moveSpeedRatio, scared && !still, false, dt);
    if (n.role === 'dealer') this.stepUp(n);
    if (far) return;
    rig.legL.rotation.z = rig.legR.rotation.z = rig.hips.rotation.z = 0;
    this.carryLoot(n.stolenMedals !== null && !still, t);
    this.sitting = machine ? damp(this.sitting, 1, 7, dt) : 0;
    if (machine) {
      this.pachislot.pose(rig, machine, this.sitting, machine.gogoLit && machine.phase === 'idle', t + this.seed, dt);
      return;
    }
    rig.head.rotation.z = 0;
    if (!still) {
      rig.hips.rotation.x -= this.stoop;
      rig.head.rotation.x += this.stoop * 0.6;
    }
    // Gunfire: collapse backwards, then clear the body away after a few seconds.
    // Takedown: knees give way first, then the body folds gently forward and stays put.
    const ease = this.slump * this.slump * (3 - 2 * this.slump);
    rig.body.rotation.x = this.fall * (Math.PI / 2) - ease * (Math.PI / 2 - 0.03);
    rig.body.rotation.z = ease * 0.05;
    rig.body.position.y = this.fall * 0.14 + ease * 0.13;
    rig.layContact(Math.max(this.fall, ease), this.fall > ease ? 1 : -1);
    const sink = clamp01((this.downTime - 7) / 1.2);
    rig.root.visible = sink < 1;
    if (sink > 0) rig.root.position.y -= sink * 0.45;
    for (const c of this.cuffs) c.visible = bound;
    if (asleep || bound) {
      if (this.gun) this.gun.visible = false;
      rig.head.rotation.y = 0;
      if (bound) {
        rig.kneelBound(t + this.seed, dt);
        return;
      }
      const buckle = Math.sin(this.slump * Math.PI);
      rig.head.rotation.set(0.12 - buckle * 0.5, ease * 0.95, 0);
      rig.legL.rotation.set(buckle * 0.9 + ease * 0.06, 0, -0.1 * ease);
      rig.legR.rotation.set(buckle * 0.9 + ease * 0.42, 0, 0.22 * ease);
      rig.kneeL.rotation.x = -buckle * 1.5 - ease * 0.08;
      rig.kneeR.rotation.x = -buckle * 1.5 - ease * 0.75;
      // One arm pillowed beside the head, the other trailing along the hip; slow sleeping breath
      const breath = Math.sin(t * 1.5 + this.seed) * 0.02;
      rig.hips.rotation.x += breath * 0.5;
      rig.poseArm(rig.shoulderL, rig.elbowL, 0.1, 0, -2.2 - breath, 0.25, dt, 7);
      rig.poseArm(rig.shoulderR, rig.elbowR, 0.05, 0, 0.35 + breath, 0.15, dt, 7);
      return;
    }
    if (this.gun) this.gun.visible = n.role === 'raider' || n.alerted || n.animState === 'aim_shoot';
    if (down) {
      rig.poseArm(rig.shoulderL, rig.elbowL, 0.3, 0, -1.1, 0.3, dt);
      rig.poseArm(rig.shoulderR, rig.elbowR, 0.5, 0, 0.9, 0.5, dt);
      return;
    }
    if (n.meleeAnim !== 'none' && n.meleeAnimTimer > 0) {
      rig.strike(n.meleeAnim, 1 - clamp01(n.meleeAnimTimer / BLOW.npc[n.meleeAnim]), dt);
      return;
    }
    if (n.brawlActive) {
      rig.head.rotation.y = 0;
      rig.guard(t + this.seed, dt);
      return;
    }
    switch (n.animState) {
      case 'hands_up': {
        const tremble = Math.sin(t * 21 + this.seed) * 0.03;
        rig.poseArm(rig.shoulderL, rig.elbowL, 2.82 + tremble, 0, -0.32, 0.28, dt, 18);
        rig.poseArm(rig.shoulderR, rig.elbowR, 2.82 - tremble, 0, 0.32, 0.28, dt, 18);
        rig.head.rotation.x = -0.12;
        break;
      }
      case 'alarm_call':
        // Hunched, one hand fumbling below the counter, the other holding a phone to the ear
        rig.poseArm(rig.shoulderR, rig.elbowR, 0.95 + Math.sin(t * 13) * 0.12, 0.2, 0, 0.55, dt);
        rig.poseArm(rig.shoulderL, rig.elbowL, 1.15, -0.1, -0.55, 2.15, dt);
        break;
      case 'aim_shoot':
        rig.aimArms(0, n.role === 'raider', dt);
        break;
      case 'run':
        if (n.role === 'raider') {
          this.carry(swing, dt);
          break;
        }
        rig.poseArm(rig.shoulderL, rig.elbowL, -swing * 1.1, 0, -0.16, 1.35, dt);
        rig.poseArm(rig.shoulderR, rig.elbowR, swing * 1.1, 0, 0.16, 1.35, dt);
        break;
      default:
        if (n.role === 'raider') {
          this.carry(swing, dt);
          break;
        }
        if (n.role === 'dealer') {
          if (casino && this.dealTable(n, casino, t, dt)) break;
          this.lean = damp(this.lean, 0, 8, dt);
          rig.hips.rotation.x += this.lean;
          // Hands over the felt; every so often one flicks a card across
          const deal = Math.max(0, Math.sin(t * 1.7 + this.seed)) ** 6;
          rig.poseArm(rig.shoulderL, rig.elbowL, 0.55, -0.35, -0.05, 0.95, dt, 9);
          rig.poseArm(rig.shoulderR, rig.elbowR, 0.55 + deal * 0.5, 0.35 - deal * 0.6, 0.05, 0.95 - deal * 0.6, dt, 12);
          rig.head.rotation.set(-0.14, Math.sin(t * 0.6 + this.seed) * 0.35, 0);
          break;
        }
        if (n.role === 'cast') {
          this.hostess(castId(n), attending, t, dt);
          break;
        }
        rig.relaxArms(swing, dt, Math.sin(t * 1.5 + this.seed) * 0.02);
        rig.head.rotation.y = Math.sin(t * 0.5 + this.seed * 3) * 0.32 * (1 - clamp01(n.moveSpeedRatio * 2));
    }
  }
}

/* ------------------------------------------------------------------ */
/* Security cameras                                                    */
/* ------------------------------------------------------------------ */

interface Blocker {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Vault or service-door node that removes this blocker once it is looted. */
  doorId?: string;
}

/** Distance along a ray to an axis-aligned rectangle, or Infinity on a miss. */
function raySlab(ox: number, oz: number, dx: number, dz: number, b: Blocker): number {
  let near = 0;
  let far = Infinity;
  for (const [o, d, lo, hi] of [[ox, dx, b.minX, b.maxX], [oz, dz, b.minZ, b.maxZ]] as const) {
    if (Math.abs(d) < 1e-9) {
      if (o < lo || o > hi) return Infinity;
      continue;
    }
    const a = (lo - o) / d;
    const c = (hi - o) / d;
    near = Math.max(near, Math.min(a, c));
    far = Math.min(far, Math.max(a, c));
    if (far < near) return Infinity;
  }
  return near;
}

/** Distance along a unit ray to the rim of a disc; 0 when the origin is already inside it. */
function rayDisc(ox: number, oz: number, dx: number, dz: number, c: { x: number; z: number; r: number }): number {
  const cx = c.x - ox;
  const cz = c.z - oz;
  const dist2 = cx * cx + cz * cz;
  if (dist2 <= c.r * c.r) return 0;
  const along = cx * dx + cz * dz;
  if (along <= 0) return Infinity;
  const miss = dist2 - along * along;
  return miss >= c.r * c.r ? Infinity : along - Math.sqrt(c.r * c.r - miss);
}

/** Same boxes the simulation raycasts against. */
const COVER: readonly AABB[] = buildStaticColliders('city');

const CONE_RAYS = 40;
const CONE_MAX_RAYS = 640;
const CONE_FLOOR_Y = 0.12;
/** Rays stop just shy of a surface so the sheet never touches the far face of a wall. */
const CONE_SKIN = 0.03;
/** Cover is cast slightly oversize, so the sliver between two rays flanking a corner stays off the real wall. */
const CONE_MARGIN = 0.015;

/**
 * Floor-projected visibility polygon of one camera. Rays are cast at even spacing plus either
 * side of every wall corner and smoke tangent, so the outline follows cover exactly: it stops
 * at partitions, closed vault and service doors, and the edge of a smoke cloud. Glazing never
 * stops a lens (intact or smashed), so cones spill onto the pavement exactly as far as the
 * simulation's sight test does.
 */
class VisionCone {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;
  private readonly geometry = new THREE.BufferGeometry();
  private readonly position: THREE.BufferAttribute;
  private readonly fade: THREE.BufferAttribute;
  private readonly index: THREE.BufferAttribute;
  private readonly blockers: Blocker[] = [];
  private readonly mounts: AABB[] = [];
  private readonly angles: number[] = [];
  private key = '';

  constructor(private readonly spec: { x: number; y: number; z: number; range: number; half: number }, buildingId: SecurityCameraState['buildingId']) {
    const { x, z, range } = spec;
    for (const c of COVER) {
      const dx = Math.max(c.minX - x, 0, x - c.maxX);
      const dz = Math.max(c.minZ - z, 0, z - c.maxZ);
      const gap = Math.hypot(dx, dz);
      if (gap >= range) continue;
      if (c.buildingId === buildingId && (c.tag === 'wall' || c.tag === 'glass')) this.mounts.push(c);
      // Low furniture is looked over, and a bracket may overlap its own wall
      if (c.tag === 'glass' || c.maxY < spec.y || dx + dz <= CONE_MARGIN) continue;
      const m = CONE_MARGIN;
      this.blockers.push({ minX: c.minX - m, maxX: c.maxX + m, minZ: c.minZ - m, maxZ: c.maxZ + m, doorId: c.dynamicId });
    }

    const verts = CONE_MAX_RAYS + 1 + 6;
    this.position = new THREE.BufferAttribute(new Float32Array(verts * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.fade = new THREE.BufferAttribute(new Float32Array(verts), 1).setUsage(THREE.DynamicDrawUsage);
    this.index = new THREE.BufferAttribute(new Uint16Array((CONE_MAX_RAYS + 2) * 3), 1).setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position', this.position);
    this.geometry.setAttribute('aFade', this.fade);
    this.geometry.setIndex(this.index);
    this.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), range + spec.y);

    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: new THREE.Color(0xffb347) },
        uOpacity: { value: 0.2 },
        uTime: { value: 0 },
        uRange: { value: range },
        uHdr: { value: 0 }
      },
      vertexShader: /* glsl */ `
        attribute float aFade;
        varying float vFade;
        varying vec2 vFlat;
        void main() {
          vFade = aFade;
          vFlat = position.xz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity, uTime, uRange, uHdr;
        varying float vFade;
        varying vec2 vFlat;
        void main() {
          float dist = length(vFlat);
          float d = dist / uRange;
          float scan = 0.75 + 0.25 * smoothstep(0.8, 1.0, sin(dist * 2.4 - uTime * 5.0));
          float rim = smoothstep(0.965, 1.0, d) * 1.6;
          float a = uOpacity * vFade * (scan + rim) * (1.05 - d * 0.45);
          // A sunlit floor is far brighter than 1.0 in linear HDR and would swallow the tint
          gl_FragColor = vec4(uColor, mix(a, min(0.8, a * 2.4), uHdr));
          #include <colorspace_fragment>
        }`
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.onBeforeRender = (renderer) => {
      this.material.uniforms.uHdr.value = renderer.getRenderTarget() ? 1 : 0;
    };
    this.mesh.renderOrder = 3;
  }

  /** Recasts the outline, but only when the sweep, the smoke or a door actually changed. */
  refresh(yaw: number, smoke: readonly SmokeCloudState[], openDoors: ReadonlySet<string>): void {
    const { x, z, range, half } = this.spec;
    const discs = smoke
      .filter((c) => c.remainingSec > 0 && Math.hypot(c.pos.x - x, c.pos.z - z) < range + c.radius)
      .map((c) => ({ x: c.pos.x, z: c.pos.z, r: c.radius * 1.02 }));
    const key = `${yaw.toFixed(4)}|${this.blockers.map((b) => (b.doorId && openDoors.has(b.doorId) ? 1 : 0)).join('')}|${discs.map((d) => `${d.x.toFixed(2)},${d.z.toFixed(2)},${d.r.toFixed(2)}`).join(';')}`;
    if (key === this.key) return;
    this.key = key;
    const walls = this.blockers.filter((b) => !b.doorId || !openDoors.has(b.doorId));

    const angles = this.angles;
    angles.length = 0;
    for (let i = 0; i <= CONE_RAYS; i++) angles.push(-half + (2 * half * i) / CONE_RAYS);
    const mark = (px: number, pz: number): void => {
      const a = Math.atan2(x - px, z - pz) - yaw;
      const rel = Math.atan2(Math.sin(a), Math.cos(a));
      for (const e of [-1e-4, 1e-4]) if (Math.abs(rel + e) < half) angles.push(rel + e);
    };
    for (const d of discs) {
      const dist = Math.hypot(d.x - x, d.z - z);
      if (dist <= d.r) continue;
      const bearing = Math.atan2(x - d.x, z - d.z);
      const spread = Math.asin(Math.min(1, d.r / dist));
      for (let i = -10; i <= 10; i++) {
        const a = bearing + spread * Math.sin((i / 10) * (Math.PI / 2));
        mark(x - Math.sin(a) * dist, z - Math.cos(a) * dist);
      }
    }
    for (const b of walls) for (const px of [b.minX, b.maxX]) for (const pz of [b.minZ, b.maxZ]) mark(px, pz);
    angles.sort((a, b) => a - b);
    const count = Math.min(angles.length, CONE_MAX_RAYS);

    const floor = CONE_FLOOR_Y - this.spec.y;
    this.position.setXYZ(0, 0, floor, 0);
    this.fade.setX(0, 0.9);
    let tris = 0;
    for (let i = 0; i < count; i++) {
      const a = yaw + angles[i];
      const dx = -Math.sin(a);
      const dz = -Math.cos(a);
      let reach = range;
      for (const b of walls) reach = Math.min(reach, raySlab(x, z, dx, dz, b));
      for (const d of discs) reach = Math.min(reach, rayDisc(x, z, dx, dz, d));
      if (reach < range) reach = Math.max(0, reach - CONE_SKIN);
      this.position.setXYZ(i + 1, dx * reach, floor, dz * reach);
      this.fade.setX(i + 1, 0.9);
      if (i > 0) this.index.setXYZ(tris++ * 3, 0, i, i + 1);
    }
    // Sheer curtains hang from the lens to both clipped edges
    for (const [slot, edge] of [[0, 1], [1, count]]) {
      const n = count + 1 + slot * 3;
      this.position.setXYZ(n, 0, 0, 0);
      this.position.setXYZ(n + 1, 0, floor, 0);
      this.position.setXYZ(n + 2, this.position.getX(edge), floor, this.position.getZ(edge));
      this.fade.setX(n, 0.5);
      this.fade.setX(n + 1, 0.28);
      this.fade.setX(n + 2, 0.12);
      this.index.setXYZ(tris++ * 3, n, n + 1, n + 2);
    }
    this.geometry.setDrawRange(0, tris * 3);
    this.position.needsUpdate = this.fade.needsUpdate = this.index.needsUpdate = true;
  }

  tint(color: number, opacity: number, t: number): void {
    const u = this.material.uniforms;
    u.uTime.value = t;
    (u.uColor.value as THREE.Color).setHex(color);
    u.uOpacity.value = opacity;
  }

  /** Bracket anchor: vector from the lens to the closest wall face. */
  nearestWall(): { dx: number; dz: number } {
    const { x, z } = this.spec;
    let best = { dx: 0, dz: 0 };
    let bestD = Infinity;
    for (const b of this.mounts) {
      const dx = Math.min(Math.max(x, b.minX), b.maxX) - x;
      const dz = Math.min(Math.max(z, b.minZ), b.maxZ) - z;
      const d = Math.hypot(dx, dz);
      if (d < bestD && (dx === 0 || dz === 0)) {
        bestD = d;
        best = { dx, dz };
      }
    }
    return best;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}

class CameraView {
  readonly root = new THREE.Group();
  private readonly pan = new THREE.Group();
  private readonly tilt = new THREE.Group();
  private readonly ledMat: THREE.MeshStandardMaterial;
  private readonly cone: VisionCone;
  private readonly spark: THREE.Mesh;
  private readonly sparkMat: THREE.MeshBasicMaterial;
  private droop = 0;

  constructor(c: SecurityCameraState, kit: EntityKit) {
    this.root.position.set(c.pos.x, c.pos.y, c.pos.z);
    const metal = kit.lib.painted(0.45, 0.35);
    // The cone lives in world axes (not under `pan`): cover does not turn with the lens
    this.cone = new VisionCone({ x: c.pos.x, y: c.pos.y, z: c.pos.z, range: c.range, half: c.fovHalfAngle }, c.buildingId);
    this.root.add(this.cone.mesh);

    const mount = new PartBuilder();
    const o = this.cone.nearestWall();
    const len = Math.hypot(o.dx, o.dz);
    if (len > 0) {
      mount.box(0xcfd6db, o.dx / 2, 0.2, o.dz / 2, o.dx ? len : 0.07, 0.07, o.dz ? len : 0.07);
      mount.box(0xe9edf0, o.dx, 0.2, o.dz, o.dx ? 0.06 : 0.3, 0.3, o.dz ? 0.06 : 0.3);
    }
    mount.cyl(0xcfd6db, 0, 0.13, 0, 0.05, 0.05, 0.16, 10);
    this.root.add(mount.mesh(metal), this.pan);
    this.pan.add(this.tilt);
    const housing = new PartBuilder();
    housing.box(0xf0f3f5, 0, 0, -0.06, 0.19, 0.17, 0.44);
    housing.box(0xd4dade, 0, 0.1, -0.1, 0.23, 0.025, 0.54);
    housing.cyl(0x14171b, 0, 0, -0.31, 0.066, 0.075, 0.09, 16, { rx: Math.PI / 2 });
    housing.box(0x2a3037, 0, 0, 0.18, 0.14, 0.13, 0.06);
    this.tilt.add(housing.mesh(metal));
    this.ledMat = new THREE.MeshStandardMaterial({ color: 0x200404, emissive: 0xff2a2a, emissiveIntensity: 2.5 });
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.046, 16), this.ledMat);
    lens.position.z = -0.358;
    lens.rotation.y = Math.PI;
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 8), this.ledMat);
    led.position.set(0.06, 0.075, -0.29);
    this.tilt.add(lens, led);
    this.sparkMat = new THREE.MeshBasicMaterial({ color: 0xffc860, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    this.spark = new THREE.Mesh(new THREE.OctahedronGeometry(0.08), this.sparkMat);
    this.spark.position.z = -0.3;
    this.tilt.add(this.spark);
  }

  update(c: SecurityCameraState, smoke: readonly SmokeCloudState[], openDoors: ReadonlySet<string>, t: number, dt: number): void {
    const powered = !c.disabled && c.powerOffRemaining <= 0;
    if (!c.disabled) this.pan.rotation.y = c.currentYaw;
    // Shot cameras hang broken; an unpowered one just nods off a little
    this.droop = damp(this.droop, c.disabled ? 1 : powered ? 0 : 0.35, 7, dt);
    this.tilt.rotation.x = -0.34 - this.droop * 0.75;
    this.tilt.rotation.z = c.disabled ? this.droop * 0.35 : 0;
    this.cone.mesh.visible = powered;
    this.sparkMat.opacity = 0;
    if (c.disabled) {
      const flicker = Math.sin(t * 31) * Math.sin(t * 7.3) > 0.72;
      this.ledMat.emissive.setHex(0xff2a2a);
      this.ledMat.emissiveIntensity = flicker ? 0.8 : 0.02;
      this.sparkMat.opacity = flicker ? 0.8 : 0;
      this.spark.scale.setScalar(0.5 + Math.random() * 1.1);
      return;
    }
    if (!powered) {
      // Backup cell: amber blink, quickening as the grid is about to come back
      const rate = c.powerOffRemaining < 6 ? 4 : 1.25;
      this.ledMat.emissive.setHex(0xffa21a);
      this.ledMat.emissiveIntensity = (t * rate) % 1 < 0.45 ? 5 : 0.02;
      return;
    }
    this.cone.refresh(c.currentYaw, smoke, openDoors);
    const alert = clamp01(c.alertLevel);
    const pulse = 0.5 + 0.5 * Math.sin(t * (alert > 0 ? 14 : 2.4));
    this.cone.tint(alert > 0 ? 0xff1c30 : 0xff9418, alert > 0 ? 0.36 + alert * 0.14 + pulse * 0.16 : 0.27 + pulse * 0.04, t);
    this.ledMat.emissive.setHex(0xff2a2a);
    this.ledMat.emissiveIntensity = alert > 0 ? 3 + pulse * 5 : 2.2;
  }

  dispose(): void {
    this.cone.dispose();
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    this.ledMat.dispose();
    this.sparkMat.dispose();
  }
}

/* ------------------------------------------------------------------ */
/* Entity layer                                                        */
/* ------------------------------------------------------------------ */

const SIREN_LIGHTS = 2;
/** Height of the overhead tag above the feet or the road, by what is under it. */
const TAG_Y = { foot: 2.22, crouch: 1.9, getaway: 2.15, police: 2.3, civilian: 2.15, motorcycle: 2.15, tank: 3.5 } as const;
/** Phases in which the protagonist is a guest at a table, a cutscene or not in play at all. */
const TAG_HIDDEN: ReadonlySet<GameSnapshot['phase']> = new Set(['title', 'casino', 'girls_bar', 'wanted_board', 'gameover']);

/** "YOU" floating over the protagonist: white for a civilian, red for a criminal. Keeps one size on screen. */
class PlayerTag {
  readonly sprite: THREE.Sprite;
  private readonly faces: Record<'civilian' | 'criminal', THREE.CanvasTexture>;
  private readonly material: THREE.SpriteMaterial;

  constructor(lib: MaterialLibrary) {
    this.faces = { civilian: lib.nameTag('YOU', '#ffffff'), criminal: lib.nameTag('YOU', '#ff3b4e') };
    this.material = new THREE.SpriteMaterial({ map: this.faces.civilian, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false });
    this.sprite = new THREE.Sprite(this.material);
    this.sprite.visible = false;
  }

  update(s: GameSnapshot, body: THREE.Object3D, t: number): void {
    const p = s.player;
    const car = p.inVehicleId ? s.vehicles.find((v) => v.id === p.inVehicleId) : undefined;
    this.sprite.visible = !TAG_HIDDEN.has(s.phase) && !s.camera.isFirstPerson && !s.casino.activeJugglerId && (car !== undefined || body.visible);
    if (!this.sprite.visible) return;
    const face = this.faces[p.isCriminal ? 'criminal' : 'civilian'];
    if (this.material.map !== face) this.material.map = face;
    const bob = s.settings.reduceMotion ? 0 : Math.sin(t * 2.1) * 0.012;
    if (car) this.sprite.position.set(car.pos.x, car.pos.y + TAG_Y[car.kind] + bob, car.pos.z);
    else this.sprite.position.set(body.position.x, body.position.y + (p.isCrouching ? TAG_Y.crouch : TAG_Y.foot) + bob, body.position.z);
    const { pos, fov } = s.camera;
    const far = Math.hypot(pos.x - this.sprite.position.x, pos.y - this.sprite.position.y, pos.z - this.sprite.position.z);
    // Share of the view height, so it reads the same from the spring arm, over the shoulder and behind a speeding car
    const height = 2 * far * Math.tan((fov * Math.PI) / 360) * 0.053;
    this.sprite.scale.set(height * 2.4, height, 1);
  }

  dispose(): void {
    this.material.dispose();
  }
}

export class EntityLayer {
  readonly root = new THREE.Group();
  /** Drawn over the finished picture, untouched by bloom, grading and tone mapping. */
  readonly overlay = new THREE.Scene();
  private readonly tag: PlayerTag;
  /** World position of the player's muzzle this frame (used as the tracer origin). */
  readonly muzzle = new THREE.Vector3();
  private readonly kit: EntityKit;
  private readonly player: PlayerView;
  private readonly viewModel: ViewModel;
  private readonly npcs = new Map<string, NpcView>();
  private readonly vehicles = new Map<string, RoadVehicle>();
  private heli: HelicopterView | null = null;
  private readonly cameras = new Map<string, CameraView>();
  private readonly sirens: THREE.PointLight[] = [];
  private readonly camera: THREE.Camera;

  constructor(lib: MaterialLibrary, camera: THREE.Camera) {
    this.root.name = 'entities';
    this.camera = camera;
    this.kit = new EntityKit(lib);
    this.player = new PlayerView(this.kit);
    this.viewModel = new ViewModel(this.kit);
    this.root.add(this.player.rig.root);
    this.tag = new PlayerTag(lib);
    this.overlay.add(this.tag.sprite);
    camera.add(this.viewModel.root);
    for (let i = 0; i < SIREN_LIGHTS; i++) {
      const l = new THREE.PointLight(0xff2030, 0, 20, 1.6);
      this.sirens.push(l);
      this.root.add(l);
    }
  }

  update(s: GameSnapshot, events: GameEvent[], t: number, dt: number, night: number): void {
    const p = s.player;
    activeMap = s.currentMap;
    const view = s.camera.pos;
    for (const e of events) {
      if (e.type === 'tank_cannon') {
        for (const v of s.vehicles) {
          const view = this.vehicles.get(v.id);
          if (view instanceof TankView && Math.hypot(v.pos.x - e.from.x, v.pos.z - e.from.z) < 7) view.fire();
        }
      }
      if (e.type !== 'gunshot' || !e.fromPlayer) continue;
      this.player.kick();
      this.viewModel.kick(p.equippedWeapon, e.suppressed ?? false);
    }
    const firstPerson = s.camera.isFirstPerson && !p.inVehicleId;
    // A collapsed spring arm would put the lens inside the character's head
    const headDist = Math.hypot(s.camera.pos.x - p.pos.x, s.camera.pos.y - (p.pos.y + 1.5), s.camera.pos.z - p.pos.z);
    this.player.update(p, s.phase === 'casino' || (s.currentMap === 'casino' && s.casino.activeJugglerId) ? s.casino : null, !firstPerson && !p.inVehicleId && (s.phase === 'title' || s.phase === 'casino' || headDist > 0.72), t, dt);
    this.tag.update(s, this.player.rig.root, t);
    this.viewModel.update(p, firstPerson, dt, s.settings.reduceMotion);
    if (firstPerson) this.viewModel.muzzleWorld(this.muzzle);
    else this.player.muzzleWorld(this.muzzle);

    const hostId = s.phase === 'girls_bar' && s.girlsBar?.activeGirlId ? `cast_${s.girlsBar.activeGirlId}` : null;
    this.sync(this.npcs, s.npcs, (n) => new NpcView(n, this.kit), (v) => v.rig.root, (v, n) => v.update(n, s.phase === 'casino' ? s.casino : null, s.casino.jugglerMachines, n.id === hostId, t, dt, Math.hypot(n.pos.x - view.x, n.pos.z - view.z)), () => undefined);
    this.sync(this.vehicles, s.vehicles, (v): RoadVehicle => (v.kind === 'motorcycle' ? new BikeView(v, this.kit) : v.kind === 'tank' ? new TankView(this.kit) : new CarView(v, this.kit)), (v) => v.root, (v, state) => v.update(state, p, t, dt, night, Math.hypot(state.pos.x - view.x, state.pos.z - view.z)), (v) => v.dispose());
    if (s.helicopter?.active && !this.heli) {
      this.heli = new HelicopterView(this.kit);
      this.root.add(this.heli.root, this.heli.light);
    }
    this.heli?.update(s.helicopter, t, dt, night);
    // A looted vault node means the door has swung clear of the sightline
    const openDoors = new Set(s.nodes.filter((n) => (n.type === 'vault_door' || n.type === 'back_door') && n.status === 'looted').map((n) => n.id));
    this.sync(this.cameras, s.cameras, (c) => new CameraView(c, this.kit), (v) => v.root, (v, c) => v.update(c, s.smokeClouds, openDoors, t, dt), (v) => v.dispose());

    // Two pooled lights follow the closest wailing cruisers
    const wailing = s.vehicles
      .filter((v) => v.sirenOn)
      .map((v) => ({ v, d: Math.hypot(v.pos.x - s.camera.pos.x, v.pos.z - s.camera.pos.z) }))
      .sort((a, b) => a.d - b.d);
    this.sirens.forEach((l, i) => {
      const hit = wailing[i];
      if (!hit) {
        l.intensity = 0;
        return;
      }
      const phase = this.vehicles.get(hit.v.id)?.phase ?? 0;
      const red = (t * 2.6 + phase) % 1 < 0.5;
      l.position.set(hit.v.pos.x, hit.v.kind === 'tank' ? 3 : 2.3, hit.v.pos.z);
      l.color.setHex(red ? 0xff2030 : 0x2f6bff);
      l.intensity = 46 + night * 30;
    });
  }

  private sync<S extends { id: string }, V>(
    views: Map<string, V>,
    states: S[],
    create: (s: S) => V,
    root: (v: V) => THREE.Object3D,
    update: (v: V, s: S) => void,
    destroy: (v: V) => void
  ): void {
    const seen = new Set<string>();
    for (const st of states) {
      seen.add(st.id);
      let view = views.get(st.id);
      if (!view) {
        view = create(st);
        views.set(st.id, view);
        this.root.add(root(view));
      }
      update(view, st);
    }
    for (const [id, view] of views) {
      if (seen.has(id)) continue;
      this.root.remove(root(view));
      destroy(view);
      views.delete(id);
    }
  }

  dispose(): void {
    this.camera.remove(this.viewModel.root);
    this.viewModel.dispose();
    this.tag.dispose();
    this.overlay.clear();
    for (const v of this.vehicles.values()) v.dispose();
    this.heli?.dispose();
    this.heli = null;
    for (const c of this.cameras.values()) c.dispose();
    this.npcs.clear();
    this.vehicles.clear();
    this.cameras.clear();
    this.kit.dispose();
    this.root.clear();
  }
}
