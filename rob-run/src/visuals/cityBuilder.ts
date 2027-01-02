import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { CASINO_LAYOUT, CITY_LAYOUT, HOME_BARRICADE_SPEC, HOME_LAYOUT, JUGGLER_MACHINE_SPECS } from '../world/cityLayout';
import {
  EUROPEAN_ROULETTE_WHEEL,
  JUGGLER_REEL_STOPS,
  SLOT_DRUM_STOPS,
  type BackDoorSpec,
  type BaccaratState,
  type CasinoState,
  type DecorativeBuildingSpec,
  type EnterableBuildingId,
  type EnterableBuildingSpec,
  type ExteriorPropKind,
  type ExteriorPropSpec,
  type GameEvent,
  type GameSnapshot,
  type HeistNodeSpec,
  type HeistNodeState,
  type HeistNodeType,
  type InteriorPropSpec,
  type JugglerMachineSpec,
  type JugglerMachineState,
  type JugglerPremiumEffect,
  type MapId,
  type PlayerState,
  type PlayingCard,
  type PokerState,
  type RouletteBetType,
  type Vec3,
  type WallSegment
} from '../types/contracts';
import {
  BACCARAT_FELT,
  BJ_FELT,
  ContactShade,
  DRINK,
  GeometryBatch,
  MaterialLibrary,
  POKER_FELT,
  PartBuilder,
  RED_NUMBERS,
  REEL_NAMES,
  ROTOR,
  ROULETTE_FELT,
  ROULETTE_ZONES,
  SHEET,
  buildPistol,
  buildRifle,
  buildShotgun,
  buildSmg,
  buildSuppressor,
  clamp01,
  createRng,
  damp,
  disposeObject,
  rouletteCell,
  surfaceGeometry,
  type Rng,
  type GoodsSheet,
  JUGGLER_GLASS,
  JUGGLER_SPOTS,
  JUGGLER_TILE_SPOT,
  type JugglerTile,
  type SignStyle,
  type SurfaceKind
} from './materials';

/* ------------------------------------------------------------------ */
/* Ground levels (visual only – physics ground is y = 0 everywhere)    */
/* ------------------------------------------------------------------ */

const ROAD_Y = -0.05;
const WALK_Y = 0.06;
const SAND_Y = 0.02;
const SIDEWALK_W = 4;
const WB = CITY_LAYOUT.worldBounds;
/** South edge of the paved promenade; sand runs from here to the waterline. */
const BEACH_Z = 134;
const SHORE_Z = WB.maxZ;
/** Static city geometry is merged per cell of this size so distant blocks cull away. */
const CELL = 120;

/** What the world needs to know about the hour; everything else follows the shared night-glow materials. */
export interface Daylight {
  /** 0 = noon, 1 = midnight. */
  night: number;
  gold: number;
  /** Direction and colour of the sun or moon path on the water. */
  glint: THREE.Vector3;
  glintColor: THREE.Color;
  horizon: THREE.Color;
  zenith: THREE.Color;
  /** Multiplier for self-shaded water. */
  light: THREE.Color;
}

interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

const HIGHWAY: Rect = { minX: -7, maxX: 7, minZ: WB.minZ, maxZ: -168 };
/** Concrete quay around the fence van and Dock Warehouse. */
const DOCK: Rect = { minX: 108, maxX: 206, minZ: BEACH_Z, maxZ: 154 };
/** Roads as painted: boulevards carry on to the edge of the playable area. */
const GROUND_ROADS: Rect[] = [
  ...CITY_LAYOUT.roads.map((r) => (r.orientation === 'EW' ? { minX: WB.minX, maxX: WB.maxX, minZ: r.minZ, maxZ: r.maxZ } : r)),
  HIGHWAY
];

const inRect = (r: Rect, x: number, z: number, pad = 0): boolean =>
  x > r.minX - pad && x < r.maxX + pad && z > r.minZ - pad && z < r.maxZ + pad;

const isRoad = (x: number, z: number, pad = 0): boolean => GROUND_ROADS.some((r) => inRect(r, x, z, pad));

/** Rendered floor height below a point, so feet and tyres meet the raised kerbs. */
export function visualGroundY(x: number, z: number, map: MapId = 'city'): number {
  if (map !== 'city') return WALK_Y;
  if (isRoad(x, z)) return ROAD_Y;
  return z > BEACH_Z && !inRect(DOCK, x, z) ? SAND_Y : WALK_Y;
}

type Dir = 'N' | 'S' | 'E' | 'W';
const DIR_YAW: Record<Dir, number> = { S: 0, E: Math.PI / 2, N: Math.PI, W: -Math.PI / 2 };
const DIR_VEC: Record<Dir, { x: number; z: number }> = {
  N: { x: 0, z: -1 },
  S: { x: 0, z: 1 },
  E: { x: 1, z: 0 },
  W: { x: -1, z: 0 }
};
const OPPOSITE: Record<Dir, Dir> = { N: 'S', S: 'N', E: 'W', W: 'E' };

/** Face centre of a rect plus the facade length for a direction. */
function facade(b: Rect, dir: Dir): { x: number; z: number; length: number } {
  const cx = (b.minX + b.maxX) / 2;
  const cz = (b.minZ + b.maxZ) / 2;
  const v = DIR_VEC[dir];
  return {
    x: v.x === 0 ? cx : v.x > 0 ? b.maxX : b.minX,
    z: v.z === 0 ? cz : v.z > 0 ? b.maxZ : b.minZ,
    length: v.x === 0 ? b.maxX - b.minX : b.maxZ - b.minZ
  };
}

/** Street furniture comes straight from the layout, so what is drawn is exactly what collides. */
const exteriorProps = (kind: ExteriorPropKind): ExteriorPropSpec[] => CITY_LAYOUT.exteriorProps.filter((p) => p.kind === kind);

const nearestProp = (kind: ExteriorPropKind, at: Vec3): ExteriorPropSpec => {
  const distance = (p: ExteriorPropSpec): number => Math.hypot(p.pos.x - at.x, p.pos.z - at.z);
  return exteriorProps(kind).reduce((best, p) => (distance(p) < distance(best) ? p : best));
};

/* ------------------------------------------------------------------ */
/* Contact shading where things meet the ground                         */
/* ------------------------------------------------------------------ */

/** Height of the shade bands over the floor they lie on: clear of every rug and paving overlay. */
const SHADE_LIFT = 0.032;

/** Floor bands along both faces of every wall, plus a soft climb up the solid ones. */
function shadeWalls(shade: ContactShade, walls: readonly WallSegment[]): void {
  for (const w of walls) {
    const alongX = Math.abs(w.x2 - w.x1) >= Math.abs(w.z2 - w.z1);
    const [a0, a1] = alongX ? [Math.min(w.x1, w.x2), Math.max(w.x1, w.x2)] : [Math.min(w.z1, w.z2), Math.max(w.z1, w.z2)];
    const across = alongX ? (w.z1 + w.z2) / 2 : (w.x1 + w.x2) / 2;
    // Free ends (doorways) fade out; ends that run into another wall stay dark
    const joined = (a: number): boolean => {
      const [x, z] = alongX ? [a, across] : [across, a];
      return walls.some((o) => o !== w && segmentDistance(x, z, o.x1, o.z1, o.x2, o.z2) < 0.45);
    };
    const fade = Math.min(0.5, (a1 - a0) / 3);
    const spans: Array<[number, number, number, number]> = [
      [a0, a0 + fade, joined(a0) ? 1 : 0, 1],
      [a0 + fade, a1 - fade, 1, 1],
      [a1 - fade, a1, 1, joined(a1) ? 1 : 0]
    ];
    const at = (a: number, d: number, y: number): [number, number, number] => (alongX ? [a, y, across + d] : [across + d, y, a]);
    for (const side of [-1, 1]) {
      const face = side * (w.thickness / 2 + 0.02);
      const skin = side * (w.thickness / 2 + 0.032);
      const y = WALK_Y + SHADE_LIFT;
      for (const [p, q, kp, kq] of spans) {
        shade.band(at(p, face, y), at(q, face, y), at(p, face + side * 1.1, y), at(q, face + side * 1.1, y), 0.72, kp, kq);
        if (!w.isGlass) shade.band(at(p, skin, WALK_Y), at(q, skin, WALK_Y), at(p, skin, 1), at(q, skin, 1), 0.48, kp, kq);
      }
    }
  }
}

/** Darkens the floor round counters, shelves and anything else that stands on it. */
function shadeProps(shade: ContactShade, props: readonly InteriorPropSpec[]): void {
  for (const p of props) {
    if (p.kind === 'rug' || p.kind === 'corkboard' || p.kind === 'vault_frame' || p.pos.y - p.size.y / 2 > 0.35) continue;
    shade.ring(p.pos.x, p.pos.z, p.size.x - 0.06, p.size.z - 0.06, WALK_Y + SHADE_LIFT, 0.65, 0.72, 0, true);
  }
}

function shadeCity(shade: ContactShade): void {
  for (const b of CITY_LAYOUT.enterableBuildings) {
    shadeWalls(shade, b.walls);
    shadeProps(shade, b.interiorProps);
  }
  for (const { bounds: b } of CITY_LAYOUT.decorativeBuildings) {
    const [cx, cz, w, d] = [(b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2, b.maxX - b.minX, b.maxZ - b.minZ];
    const y = visualGroundY(cx, b.minZ - 0.5);
    // Just outside the 0.1 m plinth every block stands on
    shade.ring(cx, cz, w + 0.1, d + 0.1, y + SHADE_LIFT, 1.4, 0.72);
    shade.skirt(cx, cz, w + 0.21, d + 0.21, y, 0.9, 0.45);
  }
  for (const p of CITY_LAYOUT.exteriorProps) {
    const y = visualGroundY(p.pos.x, p.pos.z) + SHADE_LIFT;
    if (p.kind === 'lamp' || p.kind === 'signal' || p.kind === 'bollard' || p.kind === 'palm') shade.disc(p.pos.x, p.pos.z, p.size.x / 2, y, 0.4, 0.75);
    else shade.ring(p.pos.x, p.pos.z, p.size.x, p.size.z, y, p.kind === 'fence_van' ? 0.7 : 0.5, 0.7, p.yaw ?? 0, true);
  }
}

/** Builds a fixture in a local frame shared by both batching helpers. */
function fixture(batch: GeometryBatch, parts: PartBuilder, x: number, y: number, z: number, yaw: number, fn: () => void): void {
  batch.at(x, y, z, yaw, () => void parts.at(x, y, z, yaw, fn));
}

/** Squared-off distance from a point to a segment. */
function segmentDistance(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const t = clamp01(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}

const PATROLS: Array<[number, number, number, number]> = CITY_LAYOUT.npcSpawns.flatMap((n) => {
  const r = n.patrolRoute ?? [];
  return r.map((p, i): [number, number, number, number] => [p.x, p.z, r[(i + 1) % r.length].x, r[(i + 1) % r.length].z]);
});

/** True where street furniture will not block doors, objectives or anyone's beat. */
function isClear(x: number, z: number, pad = 0.6): boolean {
  if (isRoad(x, z, pad)) return false;
  for (const b of CITY_LAYOUT.decorativeBuildings) if (inRect(b.bounds, x, z, pad + 0.6)) return false;
  for (const b of CITY_LAYOUT.enterableBuildings) {
    if (inRect(b.bounds, x, z, pad + 0.9)) return false;
    const v = DIR_VEC[b.doorFacing];
    if (segmentDistance(x, z, b.doorCenter.x, b.doorCenter.z, b.doorCenter.x + v.x * 11, b.doorCenter.z + v.z * 11) < 3.4 + pad) return false;
  }
  for (const n of CITY_LAYOUT.heistNodes) if (!n.buildingId && Math.hypot(n.pos.x - x, n.pos.z - z) < 6 + pad) return false;
  for (const s of CITY_LAYOUT.policePrecinctSpawns) if (Math.hypot(s.pos.x - x, s.pos.z - z) < 4) return false;
  return !PATROLS.some(([ax, az, bx, bz]) => segmentDistance(x, z, ax, az, bx, bz) < pad + 0.5);
}

/* ------------------------------------------------------------------ */
/* Ground, roads, kerbs and markings                                   */
/* ------------------------------------------------------------------ */

type BlockKind = 'grass' | 'pavers' | 'dirt';

/** Ground cover of each city block, indexed [row north→south][column west→east]. */
const BLOCKS: BlockKind[][] = [
  ['grass', 'grass', 'pavers', 'grass', 'pavers'],
  ['dirt', 'pavers', 'pavers', 'grass', 'grass'],
  ['dirt', 'pavers', 'pavers', 'pavers', 'pavers']
];

function blockKind(x: number, z: number): BlockKind {
  if (z < -168) return 'dirt';
  if (z > 110) return 'pavers';
  const col = x < -140 ? 0 : x < -50 ? 1 : x < 50 ? 2 : x < 140 ? 3 : 4;
  return BLOCKS[z < -70 ? 0 : z < 20 ? 1 : 2][col];
}

/** Marked parking areas; bays open toward ±X. */
const PARKING: Rect[] = [
  { minX: 151.4, maxX: 158.6, minZ: -141, maxZ: -90 }
];

const LAWNS: Rect[] = [
  { minX: -34, maxX: 34, minZ: -149, maxZ: -141 }
];

function buildGround(lib: MaterialLibrary, batch: GeometryBatch): void {
  const asphalt = lib.surface('asphalt', 0xb6b0aa, 0.95);
  const walk = lib.surface('concrete', 0xd8cdbd, 0.95);
  const cover: Record<BlockKind, THREE.MeshStandardMaterial> = {
    pavers: lib.surface('pavers', 0xd9c2a0, 0.95),
    dirt: lib.surface('dirt', 0xd9b88c, 1),
    grass: lib.surface('grass', 0xa9bf72, 1)
  };
  const sand = lib.surface('sand', 0xf0d6a6, 1);
  const curb = lib.surface('concrete', 0xe2dacc, 0.9);

  const xs = new Set<number>([WB.minX, WB.maxX]);
  const zs = new Set<number>([WB.minZ, BEACH_Z]);
  for (const r of GROUND_ROADS) {
    for (const v of [r.minX, r.maxX, r.minX - SIDEWALK_W, r.maxX + SIDEWALK_W]) if (v > WB.minX && v < WB.maxX) xs.add(v);
    for (const v of [r.minZ, r.maxZ, r.minZ - SIDEWALK_W, r.maxZ + SIDEWALK_W]) if (v > WB.minZ && v < BEACH_Z) zs.add(v);
  }
  const gx = [...xs].sort((a, b) => a - b);
  const gz = [...zs].sort((a, b) => a - b);

  for (let i = 0; i < gx.length - 1; i++) {
    for (let j = 0; j < gz.length - 1; j++) {
      const x0 = gx[i];
      const x1 = gx[i + 1];
      const z0 = gz[j];
      const z1 = gz[j + 1];
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      if (isRoad(cx, cz)) {
        batch.ground(asphalt, x0, x1, z0, z1, ROAD_Y);
        continue;
      }
      batch.ground(isRoad(cx, cz, SIDEWALK_W) ? walk : cover[blockKind(cx, cz)], x0, x1, z0, z1, WALK_Y);
      // Raised kerb wherever this cell touches a road cell
      const h = 0.16;
      const y = WALK_Y + 0.03 - h / 2;
      if (i > 0 && isRoad((gx[i - 1] + x0) / 2, cz)) batch.box(curb, x0 + 0.1, y, cz, 0.2, h, z1 - z0);
      if (i < gx.length - 2 && isRoad((x1 + gx[i + 2]) / 2, cz)) batch.box(curb, x1 - 0.1, y, cz, 0.2, h, z1 - z0);
      if (j > 0 && isRoad(cx, (gz[j - 1] + z0) / 2)) batch.box(curb, cx, y, z0 + 0.1, x1 - x0, h, 0.2);
      if (j < gz.length - 2 && isRoad(cx, (z1 + gz[j + 2]) / 2)) batch.box(curb, cx, y, z1 - 0.1, x1 - x0, h, 0.2);
    }
  }

  // Paved aprons knit every building into its block
  const apron = lib.overlay(lib.surface('pavers', 0xe3cfb0, 0.95));
  for (const b of [...CITY_LAYOUT.enterableBuildings, ...CITY_LAYOUT.decorativeBuildings]) {
    const { minX, maxX, minZ, maxZ } = b.bounds;
    if (minZ > BEACH_Z - 10) continue;
    batch.ground(apron, minX - 4.5, maxX + 4.5, minZ - 4.5, maxZ + 4.5, WALK_Y + 0.006);
  }
  const lawn = lib.overlay(cover.grass);
  const edge = lib.flat(0xe9dcc4, 0.9);
  for (const l of LAWNS) {
    batch.ground(lawn, l.minX, l.maxX, l.minZ, l.maxZ, WALK_Y + 0.006);
    for (const z of [l.minZ, l.maxZ]) batch.box(edge, (l.minX + l.maxX) / 2, WALK_Y + 0.03, z, l.maxX - l.minX + 0.3, 0.1, 0.3, { cast: false });
    for (const x of [l.minX, l.maxX]) batch.box(edge, x, WALK_Y + 0.03, (l.minZ + l.maxZ) / 2, 0.3, 0.1, l.maxZ - l.minZ, { cast: false });
  }

  // Desert beyond the playable city, with every boulevard fading out to the horizon
  const far = lib.surface('dirt', 0xd6a878, 1);
  batch.ground(far, -820, 820, -820, BEACH_Z, -0.12);
  batch.ground(asphalt, HIGHWAY.minX, HIGHWAY.maxX, -760, WB.minZ, ROAD_Y);
  for (const r of CITY_LAYOUT.roads) {
    if (r.orientation !== 'EW') continue;
    batch.ground(asphalt, WB.maxX, 620, r.minZ, r.maxZ, ROAD_Y);
    batch.ground(asphalt, -620, WB.minX, r.minZ, r.maxZ, ROAD_Y);
  }

  // Beach: flat to the waterline, then sloping under the surf
  batch.ground(sand, -820, 820, BEACH_Z, SHORE_Z, SAND_Y);
  const slope = new THREE.PlaneGeometry(1640, 26, 1, 1);
  slope.rotateX(-Math.PI / 2);
  const sp = slope.getAttribute('position');
  for (let i = 0; i < sp.count; i++) if (sp.getZ(i) > 0) sp.setY(i, -2.6);
  slope.computeVertexNormals();
  batch.add(sand, slope, 0, SAND_Y, SHORE_Z + 13, { cast: false });

  // Quay
  batch.ground(lib.overlay(lib.surface('concrete', 0xc9beae, 0.95)), DOCK.minX, DOCK.maxX, DOCK.minZ, DOCK.maxZ, WALK_Y);
  batch.box(curb, (DOCK.minX + DOCK.maxX) / 2, 0, DOCK.maxZ, DOCK.maxX - DOCK.minX, 0.2, 0.5);
  batch.box(curb, DOCK.minX, 0, (DOCK.minZ + DOCK.maxZ) / 2, 0.5, 0.2, DOCK.maxZ - DOCK.minZ);
}

function buildRoadMarkings(lib: MaterialLibrary, batch: GeometryBatch): void {
  const yellow = lib.overlay(lib.wornPaint(0xf2b62c, 0.45), 2);
  const white = lib.overlay(lib.wornPaint(0xf1ece2, 0.45), 2);
  const zebra = lib.overlay(lib.wornPaint(0xf4efe6, 0.85), 2);
  const y = ROAD_Y + 0.012;
  const roads = CITY_LAYOUT.roads;

  const strip = (mat: THREE.Material, ns: boolean, across: number, along0: number, along1: number, w: number): void => {
    if (ns) batch.ground(mat, across - w / 2, across + w / 2, along0, along1, y);
    else batch.ground(mat, along0, along1, across - w / 2, across + w / 2, y);
  };

  for (const r of roads) {
    const ns = r.orientation === 'NS';
    const a0 = ns ? r.minZ : WB.minX;
    const a1 = ns ? r.maxZ : WB.maxX;
    const c0 = ns ? r.minX : r.minZ;
    const c1 = ns ? r.maxX : r.maxZ;
    const mid = (c0 + c1) / 2;
    const crossings = roads
      .filter((o) => o.orientation !== r.orientation && o.maxX > r.minX && o.minX < r.maxX && o.maxZ > r.minZ && o.minZ < r.maxZ)
      .map((o) => (ns ? [o.minZ, o.maxZ] : [o.minX, o.maxX]) as [number, number])
      .sort((p, q) => p[0] - q[0]);

    // Free spans between intersections
    const spans: Array<[number, number]> = [];
    let cursor = a0;
    for (const [s, e] of crossings) {
      if (s > cursor + 0.5) spans.push([cursor, s]);
      cursor = Math.max(cursor, e);
    }
    if (a1 > cursor + 0.5) spans.push([cursor, a1]);

    for (const [s, e] of spans) {
      const atCrossStart = crossings.some((c) => Math.abs(c[1] - s) < 0.01);
      const atCrossEnd = crossings.some((c) => Math.abs(c[0] - e) < 0.01);
      const innerS = s + (atCrossStart ? 5.2 : 0.4);
      const innerE = e - (atCrossEnd ? 5.2 : 0.4);
      strip(white, ns, c0 + 0.55, s + 0.2, e - 0.2, 0.14);
      strip(white, ns, c1 - 0.55, s + 0.2, e - 0.2, 0.14);
      // Four lanes: solid double centre line and dashed dividers
      for (const o of [-0.16, 0.16]) strip(yellow, ns, mid + o, innerS, innerE, 0.13);
      for (const o of [-3.4, 3.4]) for (let d = innerS + 0.6; d + 2.4 < innerE; d += 6.5) strip(white, ns, mid + o, d, d + 2.6, 0.14);
      if (e - s < 9) continue;
      for (const [flag, edge, sign] of [
        [atCrossStart, s, 1],
        [atCrossEnd, e, -1]
      ] as Array<[boolean, number, number]>) {
        if (!flag) continue;
        const near = edge + sign * 0.9;
        const farEdge = edge + sign * 3.5;
        for (let q = c0 + 1.3; q < c1 - 1; q += 1.3) {
          strip(zebra, ns, q, Math.min(near, farEdge), Math.max(near, farEdge), 0.68);
        }
        const stop = edge + sign * 4.4;
        // Stop bar only across the lanes approaching the junction
        const laneLeft = ns ? sign > 0 : sign < 0;
        const q0 = laneLeft ? c0 + 0.8 : mid + 0.3;
        const q1 = laneLeft ? mid - 0.3 : c1 - 0.8;
        if (ns) batch.ground(white, q0, q1, stop - 0.2, stop + 0.2, y);
        else batch.ground(white, stop - 0.2, stop + 0.2, q0, q1, y);
      }
    }
  }

  // Lane paint on the highway north of the gate
  for (const o of [-0.16, 0.16]) batch.ground(yellow, o - 0.07, o + 0.07, -700, -170, y);
  for (const o of [-6.4, 6.4]) batch.ground(white, o - 0.08, o + 0.08, -700, -168.5, y);

  // Parking bays
  const lot = lib.overlay(lib.surface('asphalt', 0xc2b8ad, 0.95));
  for (const p of PARKING) {
    batch.ground(lot, p.minX, p.maxX, p.minZ, p.maxZ, WALK_Y + 0.008);
    const wide = p.maxX - p.minX > 12;
    for (let z = p.minZ + 1; z <= p.maxZ - 0.9; z += 3.4) {
      if (wide) {
        batch.ground(white, p.minX + 0.4, p.minX + 5.2, z - 0.06, z + 0.06, WALK_Y + 0.014);
        batch.ground(white, p.maxX - 5.2, p.maxX - 0.4, z - 0.06, z + 0.06, WALK_Y + 0.014);
      } else batch.ground(white, p.minX + 0.6, p.maxX - 0.6, z - 0.06, z + 0.06, WALK_Y + 0.014);
    }
  }
}

/** Flush mosaic in front of the Golden Palm: a landmark you can drive across. */
function buildPlaza(lib: MaterialLibrary, batch: GeometryBatch): void {
  const x = 0;
  const z = 127;
  const k = 0.6;
  const ring = (inner: number, outer: number, mat: THREE.Material, y: number): void => {
    const geo = new THREE.RingGeometry(inner * k, outer * k, 56);
    geo.rotateX(-Math.PI / 2);
    batch.add(mat, geo, x, y, z, { cast: false });
  };
  ring(0, 11, lib.overlay(lib.surface('tile', 0xe9d3ae, 0.8)), WALK_Y + 0.008);
  ring(9.6, 10.3, lib.overlay(lib.gold(), 2), WALK_Y + 0.012);
  ring(6.9, 7.5, lib.overlay(lib.flat(0x8c1626, 0.6), 2), WALK_Y + 0.012);
  ring(0, 6.6, lib.overlay(lib.flat(0x3a0f1c, 0.16, 0.25), 2), WALK_Y + 0.012);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const geo = new THREE.CircleGeometry(0.5, 4);
    geo.rotateX(-Math.PI / 2);
    batch.add(lib.overlay(lib.gold(), 2), geo, x + Math.cos(a) * 8.6 * k, WALK_Y + 0.012, z + Math.sin(a) * 8.6 * k, { ry: -a, cast: false });
  }
}

/* ------------------------------------------------------------------ */
/* Walls                                                               */
/* ------------------------------------------------------------------ */

interface WallFrame {
  alongX: boolean;
  start: number;
  end: number;
  fixed: number;
}

function wallFrame(w: WallSegment): WallFrame {
  const alongX = Math.abs(w.x2 - w.x1) >= Math.abs(w.z2 - w.z1);
  const half = w.thickness / 2;
  return alongX
    ? { alongX, start: Math.min(w.x1, w.x2) - half, end: Math.max(w.x1, w.x2) + half, fixed: w.z1 }
    : { alongX, start: Math.min(w.z1, w.z2) - half, end: Math.max(w.z1, w.z2) + half, fixed: w.x1 };
}

/** Box in wall space: `a` runs along the wall, `d` is its depth. */
function wallBox(batch: GeometryBatch, mat: THREE.Material, f: WallFrame, a0: number, a1: number, y0: number, y1: number, d: number, off = 0, cast = true): void {
  if (a1 - a0 < 0.01 || y1 - y0 < 0.01) return;
  const c = (a0 + a1) / 2;
  const y = (y0 + y1) / 2;
  if (f.alongX) batch.box(mat, c, y, f.fixed + off, a1 - a0, y1 - y0, d, { cast });
  else batch.box(mat, f.fixed + off, y, c, d, y1 - y0, a1 - a0, { cast });
}

const FRAME_COLOR: Partial<Record<EnterableBuildingId, number>> = {
  home_house: 0xfaf0dc,
  corner_store: 0xe8efe9,
  pharmacy: 0xf4f9fb,
  laundromat: 0xeefbff,
  shell_office: 0x11161d,
  casino_hall: 0xc9983a,
  art_gallery: 0x23262c,
  girls_bar: 0x1a0d16
};
const GLASS_TINT: Partial<Record<EnterableBuildingId, [number, number]>> = {
  jewelry_store: [0xf5dfb2, 0.22],
  casino_hall: [0xffd9a0, 0.2],
  laundromat: [0x9defff, 0.24],
  shell_office: [0x1c3340, 0.6],
  girls_bar: [0xffb08a, 0.2]
};

/** Cladding other than the default sun-bleached stucco. */
const CLADDING: Partial<Record<string, SurfaceKind>> = {
  pawn_shop: 'brick',
  west_apts: 'brick',
  alley_shops_c: 'brick',
  mid_shops_s: 'brick',
  dock_warehouse: 'metal',
  harbor_lofts: 'brick',
  mid_market_b: 'brick',
  east_auto: 'metal'
};

function wallSurface(lib: MaterialLibrary, id: string, color: number): THREE.MeshStandardMaterial {
  const kind = CLADDING[id] ?? 'stucco';
  return kind === 'metal' ? lib.surface('metal', color, 0.7, 0.2) : lib.surface(kind, color, 0.95);
}

/** Height of the storefront kickplate and the bay layout shared by frames, panes and shards. */
const KICK = 0.55;
function glassGrid(w: WallSegment, len: number): { rail: number; n: number } {
  return { rail: w.height > 6 ? 3.6 : 3.05, n: Math.max(2, Math.round(len / 2.3)) };
}

interface GlassPane {
  intact: THREE.Group;
  broken: THREE.Group;
}

/** Thin prism with tinted faces and bright cut edges, appended to raw position / colour arrays. */
function shard(pos: number[], col: number[], pts: readonly [number, number][], depth: number, z: number, tint: THREE.Color): void {
  const put = (x: number, y: number, d: number, c: number): void => {
    pos.push(x, y, z + d);
    if (c < 0) col.push(tint.r, tint.g, tint.b);
    else col.push(c, c, c);
  };
  const h = depth / 2;
  for (const d of [h, -h]) for (const [x, y] of d > 0 ? pts : [...pts].reverse()) put(x, y, d, -1);
  pts.forEach(([x0, y0], i) => {
    const [x1, y1] = pts[(i + 1) % pts.length];
    put(x0, y0, h, 1.6);
    put(x0, y0, -h, 1.6);
    put(x1, y1, -h, 1.6);
    put(x0, y0, h, 1.6);
    put(x1, y1, -h, 1.6);
    put(x1, y1, h, 1.6);
  });
}

/** Teeth of glass left along one edge of an opening, pointing along (nx, ny). */
function shardEdge(
  pos: number[], col: number[], rnd: Rng, tint: THREE.Color,
  x0: number, y0: number, x1: number, y1: number, nx: number, ny: number, min: number, max: number, gaps: number
): void {
  const len = Math.hypot(x1 - x0, y1 - y0);
  const ux = (x1 - x0) / len;
  const uy = (y1 - y0) / len;
  let a = 0;
  while (a < len - 0.02) {
    const w = Math.min(len - a, 0.1 + rnd() * 0.42);
    if (rnd() > gaps) {
      const reach = min + Math.pow(rnd(), 1.8) * (max - min);
      const tip = a + w * (0.15 + rnd() * 0.7);
      shard(pos, col, [
        [x0 + ux * a, y0 + uy * a],
        [x0 + ux * (a + w), y0 + uy * (a + w)],
        [x0 + ux * tip + nx * reach, y0 + uy * tip + ny * reach]
      ], 0.018, (rnd() - 0.5) * 0.02, tint);
    }
    a += w;
  }
}

/** Swappable half of a storefront window: a whole pane with its sill, or a jagged empty frame. */
function createGlassPane(lib: MaterialLibrary, b: EnterableBuildingSpec, w: WallSegment, rnd: Rng): GlassPane {
  const f = wallFrame(w);
  const len = f.end - f.start;
  const mid = (f.start + f.end) / 2;
  const t = w.thickness;
  const { rail, n } = glassGrid(w, len);
  const [tintHex, opacity] = GLASS_TINT[b.id] ?? [0xa9dbe6, 0.22];
  const frame = FRAME_COLOR[b.id] ?? 0x3a3128;
  const intact = new THREE.Group();
  const broken = new THREE.Group();
  for (const g of [intact, broken]) {
    g.position.set(f.alongX ? mid : f.fixed, 0, f.alongX ? f.fixed : mid);
    g.rotation.y = f.alongX ? 0 : Math.PI / 2;
  }
  broken.visible = false;
  const half = len / 2;
  const post = (i: number): number => -half + (len - 0.16) * (i / n) + 0.08;

  const metal = lib.painted(0.36, 0.45);
  const sill = new PartBuilder();
  sill.box(b.accentColor, 0, KICK / 2, 0, len - 0.32, KICK, t * 0.92);
  sill.box(frame, 0, KICK + 0.05, 0, len - 0.32, 0.1, t * 0.98);
  for (const s of [-1, 1]) sill.box(frame, 0, KICK * 0.5, s * t * 0.47, len - 0.9, KICK * 0.55, 0.03);
  for (let i = 1; i < n; i++) sill.box(frame, post(i), (KICK + rail) / 2, 0, 0.12, rail - KICK, t * 0.55);
  // Slim inner bead gives every bay a crisp metal outline
  for (let i = 0; i < n; i++) {
    const c = (post(i) + post(i + 1)) / 2;
    const bw = post(i + 1) - post(i) - 0.13;
    for (const y of [KICK + 0.12, rail - 0.02]) sill.box(0xb9c0c4, c, y, 0, bw, 0.035, 0.09);
  }
  intact.add(sill.mesh(metal));
  const pane = new THREE.Mesh(new THREE.BoxGeometry(len - 0.16, w.height - 0.2 - KICK, 0.03), lib.glass(tintHex, opacity, 0.95));
  pane.position.y = (KICK + w.height - 0.2) / 2;
  pane.renderOrder = 1;
  intact.add(pane);

  const stub = new PartBuilder();
  stub.box(frame, 0, 0.05, 0, len - 0.32, 0.1, t * 0.9);
  for (let i = 1; i < n; i++) stub.box(frame, post(i), rail - 0.14, 0, 0.12, 0.28, t * 0.5, { rz: (rnd() - 0.5) * 0.35 });
  broken.add(stub.mesh(metal));
  const pos: number[] = [];
  const col: number[] = [];
  const tint = new THREE.Color(tintHex);
  const x0 = -half + 0.16;
  const x1 = half - 0.16;
  // Walk-through opening: low teeth on the sill, long ones hanging from the transom and posts
  shardEdge(pos, col, rnd, tint, x0, 0.1, x1, 0.1, 0, 1, 0.04, 0.24, 0.25);
  shardEdge(pos, col, rnd, tint, x0, rail, x1, rail, 0, -1, 0.1, 0.75, 0.08);
  shardEdge(pos, col, rnd, tint, x0, 0.1, x0, rail, 1, 0, 0.06, 0.6, 0.12);
  shardEdge(pos, col, rnd, tint, x1, 0.1, x1, rail, -1, 0, 0.06, 0.6, 0.12);
  // Transom lights above the rail keep their mullions
  for (let i = 0; i < n; i++) {
    const a0 = post(i) + 0.08;
    const a1 = post(i + 1) - 0.08;
    const top = w.height - 0.22;
    const reach = Math.min(0.75, (top - rail) * 0.45);
    shardEdge(pos, col, rnd, tint, a0, rail + 0.12, a1, rail + 0.12, 0, 1, 0.1, reach, 0.1);
    shardEdge(pos, col, rnd, tint, a0, top, a1, top, 0, -1, 0.1, reach, 0.1);
    shardEdge(pos, col, rnd, tint, a0, rail + 0.12, a0, top, 1, 0, 0.08, reach, 0.15);
    shardEdge(pos, col, rnd, tint, a1, rail + 0.12, a1, top, -1, 0, 0.08, reach, 0.15);
  }
  // Debris on both sides of the frame
  const flat = lib.glassShard();
  const debris: number[] = [];
  const debrisCol: number[] = [];
  for (let i = 0; i < Math.round(len * 9); i++) {
    const r = 0.03 + Math.pow(rnd(), 3) * 0.17;
    const cx = x0 + rnd() * (x1 - x0);
    const cz = (rnd() - 0.5) * (rnd() + 0.35) * 4.2;
    const a = rnd() * 6.28;
    for (let k = 0; k < 3; k++) {
      const q = a - k * 2.1 - rnd() * 0.5;
      const rr = r * (0.5 + rnd() * 0.5);
      debris.push(cx + Math.cos(q) * rr, WALK_Y + 0.03 + rnd() * 0.03, cz + Math.sin(q) * rr);
      const c = i % 4 === 0 ? 1.5 : 1;
      debrisCol.push(tint.r * c, tint.g * c, tint.b * c);
    }
  }
  for (const [p, c] of [[pos, col], [debris, debrisCol]] as const) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, flat);
    mesh.renderOrder = 1;
    broken.add(mesh);
  }
  return { intact, broken };
}

/** Replacement finishes, used by the safehouse as it is upgraded. */
interface Skin {
  wall: THREE.MeshStandardMaterial;
  frame: THREE.MeshStandardMaterial;
  accent: THREE.MeshStandardMaterial;
}

function buildWall(lib: MaterialLibrary, batch: GeometryBatch, b: EnterableBuildingSpec, w: WallSegment, skin?: Skin): void {
  const f = wallFrame(w);
  const wallMat = skin?.wall ?? wallSurface(lib, b.id, b.wallColor);
  const frame = skin?.frame ?? lib.flat(FRAME_COLOR[b.id] ?? 0x3a3128, 0.5, 0.25);
  const [glassTint, glassOpacity] = GLASS_TINT[b.id] ?? [0xa9dbe6, 0.22];
  const accent = skin?.accent ?? lib.flat(b.accentColor, 0.6, 0.1);
  const t = w.thickness;
  const len = f.end - f.start;

  if (w.isGlass) {
    // Static head, transom and end posts; everything a car can plough through lives in the pane group
    const { rail, n } = glassGrid(w, len);
    wallBox(batch, frame, f, f.start, f.end, w.height - 0.22, w.height, t * 0.94);
    wallBox(batch, frame, f, f.start, f.end, rail, rail + 0.12, t * 0.5);
    for (let i = 0; i <= n; i++) {
      const a = f.start + (len - 0.16) * (i / n) + 0.08;
      wallBox(batch, frame, f, a - 0.08, a + 0.08, i === 0 || i === n ? 0 : rail, w.height - 0.2, t * 0.6);
    }
    if (w.glassId) return;
    wallBox(batch, accent, f, f.start, f.end, 0, KICK, t * 0.92);
    wallBox(batch, frame, f, f.start, f.end, KICK, KICK + 0.1, t * 0.98);
    wallBox(batch, lib.glass(glassTint, glassOpacity), f, f.start + 0.05, f.end - 0.05, KICK, w.height - 0.2, 0.05, 0, false);
    return;
  }

  if (!w.hasWindow) {
    wallBox(batch, wallMat, f, f.start, f.end, 0, w.height, t);
  } else {
    const tall = w.height > 6;
    // The lounge shows itself off through shop-sized panes
    const shop = b.id === 'girls_bar';
    const sill = shop ? 0.7 : tall ? 1.5 : 1.25;
    const head = tall ? 5.0 : shop ? 3.3 : 2.95;
    const winW = shop ? 3.1 : tall ? 1.7 : 1.9;
    const n = Math.max(1, Math.floor((len - 1.4) / (shop ? 4.4 : tall ? 4.2 : 3.6)));
    const pitch = len / n;
    wallBox(batch, wallMat, f, f.start, f.end, 0, sill, t);
    wallBox(batch, wallMat, f, f.start, f.end, head, w.height, t);
    let cursor = f.start;
    const glass = lib.glass(glassTint, Math.max(0.3, glassOpacity));
    for (let i = 0; i < n; i++) {
      const c = f.start + pitch * (i + 0.5);
      const a0 = c - winW / 2;
      const a1 = c + winW / 2;
      wallBox(batch, wallMat, f, cursor, a0, sill, head, t);
      cursor = a1;
      wallBox(batch, glass, f, a0, a1, sill, head, 0.05, 0, false);
      const d = t + 0.12;
      wallBox(batch, frame, f, a0 - 0.1, a0 + 0.06, sill - 0.08, head + 0.08, d);
      wallBox(batch, frame, f, a1 - 0.06, a1 + 0.1, sill - 0.08, head + 0.08, d);
      wallBox(batch, frame, f, a0 - 0.1, a1 + 0.1, head - 0.04, head + 0.12, d);
      wallBox(batch, frame, f, a0 - 0.18, a1 + 0.18, sill - 0.14, sill + 0.04, d + 0.14);
      wallBox(batch, frame, f, a0 - 0.2, a1 + 0.2, head + 0.12, head + 0.2, d + 0.2);
      wallBox(batch, frame, f, c - 0.035, c + 0.035, sill, head, 0.12);
      wallBox(batch, frame, f, a0, a1, (sill + head) / 2 - 0.035, (sill + head) / 2 + 0.035, 0.12);
    }
    wallBox(batch, wallMat, f, cursor, f.end, sill, head, t);
  }
  // Skirting stripe in the building accent
  wallBox(batch, accent, f, f.start + 0.02, f.end - 0.02, WALK_Y, 0.34, t + 0.05);
}

/* ------------------------------------------------------------------ */
/* Enterable buildings                                                 */
/* ------------------------------------------------------------------ */

const ENTERABLE_SIGNS: Record<EnterableBuildingId, Omit<SignStyle, 'width' | 'height'>> = {
  home_house: { background: '#5a3524', color: '#ffe9c4', border: '#d99a5a', font: 'script', emissive: 0.45 },
  corner_store: { background: '#0f7a4c', color: '#ffffff', glow: '#8dffcb', border: '#ffd84a', emissive: 0.85 },
  pharmacy: { background: '#0a6fae', color: '#ffffff', glow: '#9fe2ff', border: '#e8f8ff', emissive: 0.85 },
  pawn_shop: { background: '#2b1a08', color: '#ffc04d', glow: '#ff8a1f', border: '#f59e0b', emissive: 1 },
  jewelry_store: { background: '#171b26', color: '#f8d98a', glow: '#b9801f', border: '#d4a028', font: 'serif', emissive: 0.85 },
  art_gallery: { background: '#f4efe6', color: '#7d1f24', border: '#9b2c2c', font: 'serif', emissive: 0.35 },
  bank: { background: '#e9dfc8', color: '#6b4a12', border: '#a97b20', font: 'serif', emissive: 0.3 },
  casino_hall: { background: '#2a0a14', color: '#ffe9b0', glow: '#ffae2a', border: '#ffd06a', font: 'serif', emissive: 1.4 },
  laundromat: { background: '#063844', color: '#c8fbff', glow: '#12dcff', border: '#22e6ff', emissive: 1.25 },
  shell_office: { background: '#0c1218', color: '#d5fff0', glow: '#10b981', border: '#1f6f57', emissive: 0.75 },
  girls_bar: { background: '#16060f', color: '#ffe6f0', glow: '#ff3f8e', border: '#ffb25a', font: 'script', emissive: 1.35 }
};

/** `garage` marks lamps that only exist from that garage level on. */
type LightAnchor = { x: number; y: number; z: number; color: number; power: number; garage?: number };

/** How the safehouse is lit at each tier: a bare bulb, clean recessed spots, amber coves. */
const HOME_LIGHTING: Array<{ power: number; tint: number }> = [
  { power: 0.55, tint: 0xffa65a },
  { power: 1, tint: 0xffe6c4 },
  { power: 0.72, tint: 0xffcf8a }
];

/** Interior fill lights; the pool below follows whichever are closest to the player. */
const LIGHT_ANCHORS: Record<MapId, LightAnchor[]> = {
  home: [
    { x: -6.4, y: 3.5, z: -3.2, color: 0xffcf96, power: 34 },
    { x: -10, y: 2.4, z: -5.6, color: 0x9dffc8, power: 5 },
    { x: 8, y: 3.7, z: -3.4, color: 0xfff1d6, power: 40 },
    { x: 11.4, y: 2.6, z: -6.5, color: 0xffd9a0, power: 14 },
    { x: 18.3, y: 3.6, z: -3, color: 0xfff1da, power: 40, garage: 1 },
    { x: 27, y: 3.5, z: -3, color: 0xfff0dc, power: 40, garage: 2 }
  ],
  casino: [
    { x: 0, y: 4.9, z: 13, color: 0xffd08a, power: 50 },
    { x: 0, y: 4.6, z: 2.6, color: 0xffd9a0, power: 44 },
    { x: 0, y: 4.4, z: -9.6, color: 0xffc27a, power: 44 },
    { x: -11, y: 4.2, z: -14, color: 0xff9ac8, power: 34 },
    { x: -17.6, y: 4.2, z: -10, color: 0xffd9b0, power: 30 },
    { x: -17.6, y: 4.2, z: 0.5, color: 0xffd9b0, power: 30 },
    { x: -17.6, y: 4.2, z: 11, color: 0xffd9b0, power: 30 },
    { x: 16.4, y: 4.4, z: -7.6, color: 0xffd9a0, power: 42 },
    { x: 20.6, y: 4.2, z: 4.4, color: 0xffcf8a, power: 34 },
    { x: 21.4, y: 4.2, z: 12, color: 0xfff0d8, power: 26 }
  ],
  city: [
    { x: -103.5, y: 3.9, z: 54, color: 0xf2f6ff, power: 36 },
    { x: -95, y: 3.9, z: 50, color: 0xf2f6ff, power: 24 },
    { x: -100, y: 4.1, z: -31.5, color: 0xeaf7ff, power: 38 },
    { x: -100, y: 4.1, z: -41.5, color: 0xdff2ff, power: 26 },
    { x: -18, y: 4.1, z: 58, color: 0xffd9a3, power: 38 },
    { x: -18, y: 3.8, z: 47.6, color: 0xffcf96, power: 22 },
    { x: 89, y: 4.2, z: 57.5, color: 0xffe9c4, power: 42 },
    { x: 89, y: 3.8, z: 47.3, color: 0xffd9a0, power: 22 },
    { x: 83, y: 5.1, z: -28.6, color: 0xfff3df, power: 42 },
    { x: 97, y: 5.1, z: -28.6, color: 0xfff3df, power: 42 },
    { x: 90, y: 5.0, z: -41.8, color: 0xfff0d6, power: 44 },
    { x: -11, y: 5.8, z: -107, color: 0xffe2b0, power: 60 },
    { x: 11, y: 5.8, z: -107, color: 0xffe2b0, power: 60 },
    { x: 0, y: 5.4, z: -120, color: 0xffe6c0, power: 30 },
    { x: 0, y: 4.4, z: -129.5, color: 0xffd28a, power: 50 },
    { x: -20, y: 3.8, z: -40, color: 0xc9f6ff, power: 30 },
    { x: -20, y: 3.8, z: -32, color: 0xe6fbff, power: 26 },
    { x: 172, y: 4.0, z: 53, color: 0xd6fff0, power: 34 },
    { x: 18, y: 2.7, z: 73.6, color: 0xffb765, power: 12 },
    { x: -96.6, y: 2.9, z: 87.2, color: 0xffc294, power: 24 },
    { x: -89.4, y: 2.9, z: 87.2, color: 0xffc294, power: 24 },
    { x: -104, y: 3.3, z: 85.5, color: 0xff6a98, power: 30 },
    { x: -82, y: 3.3, z: 86.5, color: 0xe06aff, power: 26 }
  ]
};

const WASHER_PITCH = 1.24;
const SHOP_PALETTE = [0xe4573d, 0xf3b63a, 0x2f9e78, 0x3b82c4, 0xf4ede0, 0xd9478a, 0x7bb342];

/* ------------------------------------------------------------------ */
/* Small goods: cans, bottles, cartons, tills                          */
/* ------------------------------------------------------------------ */

type Outline = ReadonlyArray<readonly [radius: number, y: number]>;

/** Turned shape from bottom to top; U runs once round, starting in front (+Z). */
function lathe(points: Outline, seg: number, arc = TAU, start = 0): THREE.BufferGeometry {
  return new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), seg, start, arc);
}

/** Squeezes 0..1 UVs into one cell of a label sheet, optionally into a part of it. */
function sheetUv(geo: THREE.BufferGeometry, cell: number, u0 = 0, u1 = 1): THREE.BufferGeometry {
  const uv = geo.getAttribute('uv');
  const col = cell % SHEET.cols;
  const row = Math.floor(cell / SHEET.cols);
  for (let i = 0; i < uv.count; i++) {
    const u = 0.002 + (u0 + uv.getX(i) * (u1 - u0)) * 0.996;
    uv.setXY(i, (col + u) / SHEET.cols, (SHEET.rows - 1 - row + 0.002 + uv.getY(i) * 0.996) / SHEET.rows);
  }
  return geo;
}

const DRINK_CELLS = Object.keys(DRINK).length;
const LIQUIDS: Record<number, number> = {
  [DRINK.cola]: 0x3a1408, [DRINK.volt]: 0xb4e02a, [DRINK.orange]: 0xff7a14, [DRINK.coffee]: 0x3b1e10,
  [DRINK.tea]: 0x9aa02c, [DRINK.sport]: 0xc4dce6, [DRINK.lemon]: 0xf2dc4a, [DRINK.peach]: 0xe89a5a
};

/** 350 ml aluminium can. `front` models only the half that shows, for packed shelves. `k` scales it. */
function drinkCan(lib: MaterialLibrary, batch: GeometryBatch, x: number, y: number, z: number, cell: number, o: { k?: number; yaw?: number; front?: boolean; seg?: number } = {}): void {
  const k = o.k ?? 1;
  const r = 0.033 * k;
  const h = 0.122 * k;
  const seg = o.seg ?? 20;
  const arc = o.front ? Math.PI : TAU;
  const start = o.front ? -Math.PI / 2 : 0;
  // Logos sit a quarter and three quarters round the print
  const yaw = (o.yaw ?? 0) - (o.front ? 0 : Math.PI / 2);
  const wrap = sheetUv(lathe([[r, h * 0.075], [r, h * 0.885]], seg, arc, start), cell, 0, o.front ? 0.5 : 1);
  batch.add(lib.goods('drinks'), wrap, x, y, z, { ry: yaw, keepUv: true, cast: !o.front });
  const alu = lib.plate(0xdfe4e8, 0.24);
  const cap: Outline = [[r, h * 0.885], [r * 0.85, h * 0.962], [r * 0.87, h * 0.985], [r * 0.86, h], [r * 0.81, h], [r * 0.79, h * 0.972], [0, h * 0.972]];
  batch.add(alu, lathe(cap, seg, arc, start), x, y, z, { ry: yaw, cast: false });
  if (o.front) return;
  batch.add(alu, lathe([[r * 0.7, h * 0.02], [r * 0.78, 0], [r * 0.86, 0], [r, h * 0.075]], seg), x, y, z, { cast: false });
  // Ring pull, rivet and the scored mouth
  batch.at(x, y, z, yaw, () => {
    batch.add(alu, new THREE.TorusGeometry(r * 0.22, r * 0.05, 5, 14), 0, h * 0.985, r * 0.24, { rx: Math.PI / 2, cast: false });
    batch.box(alu, 0, h * 0.984, r * -0.02, r * 0.3, h * 0.008, r * 0.34, { cast: false });
    batch.cyl(alu, 0, h * 0.987, 0, r * 0.07, r * 0.07, h * 0.012, 8, { cast: false });
    batch.add(lib.flat(0x8f979d, 0.5, 0.5), new THREE.CircleGeometry(r * 0.3, 14).scale(0.85, 1, 1), 0, h * 0.975, -r * 0.4, { rx: -Math.PI / 2, cast: false });
  });
}

/** PET bottle (500 ml) or, with `glass`, a long-necked glass one. */
function drinkBottle(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, x: number, y: number, z: number, cell: number, o: { k?: number; yaw?: number; front?: boolean; glass?: boolean; cap?: number; tint?: number; seg?: number; label?: THREE.Material } = {}): void {
  const k = o.k ?? 1;
  const r = (o.glass ? 0.034 : 0.033) * k;
  const h = (o.glass ? 0.255 : 0.212) * k;
  const seg = o.seg ?? 20;
  const arc = o.front ? Math.PI : TAU;
  const start = o.front ? -Math.PI / 2 : 0;
  const yaw = (o.yaw ?? 0) - (o.front ? 0 : Math.PI / 2);
  const body: Outline = o.glass
    ? [[r * 0.8, 0], [r, h * 0.02], [r, h * 0.5], [r * 0.92, h * 0.57], [r * 0.46, h * 0.69], [r * 0.36, h * 0.76], [r * 0.34, h * 0.92]]
    : [[r * 0.62, h * 0.015], [r * 0.86, 0], [r, h * 0.05], [r, h * 0.13], [r * 0.94, h * 0.155], [r, h * 0.18], [r * 0.985, h * 0.62], [r, h * 0.66], [r * 0.9, h * 0.745], [r * 0.6, h * 0.835], [r * 0.42, h * 0.875], [r * 0.4, h * 0.91]];
  const tint = o.tint ?? LIQUIDS[cell];
  batch.add(lib.liquid(tint, o.glass ? 0.93 : cell === DRINK.sport ? 0.62 : 0.94), lathe(body, seg, arc, start), x, y, z, { ry: yaw, cast: !o.front });
  const [lo, hi] = o.glass ? [0.12, 0.44] : [0.25, 0.6];
  const band = lathe([[r * 1.012, h * lo], [r * 1.012, h * hi]], seg, arc, start);
  batch.add(o.label ?? lib.bottleLabel(), o.label ? band : sheetUv(band, cell, 0, o.front ? 0.5 : 1), x, y, z, { ry: yaw, keepUv: true, cast: false });
  const cap = o.cap ?? [0xd8141f, 0x1c1f22, 0xff8a1c, 0xe8d9b8, 0xffffff, 0x1a86f0, 0x2f8a3e, 0xf0747c][cell];
  const cy = h * (o.glass ? 0.945 : 0.945);
  parts.cyl(cap, x, y + cy, z, r * 0.43, r * 0.44, h * 0.07, o.front ? 8 : 16);
  if (!o.front) parts.cyl(cap, x, y + h * 0.9, z, r * 0.49, r * 0.49, h * 0.012, 16);
}

/** Printed carton: the front fills the sheet cell, the other faces take its plain margin. Local +Z is the front. */
function carton(lib: MaterialLibrary, batch: GeometryBatch, sheet: GoodsSheet, cell: number, x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0): void {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) {
    const face = Math.floor(i / 4);
    if (face >= 4) uv.setX(i, 0.125 + uv.getX(i) * 0.875);
    else uv.setXY(i, 0.02 + uv.getX(i) * 0.08, 0.3 + uv.getY(i) * 0.1);
  }
  batch.add(lib.goods(sheet), sheetUv(geo, cell), x, y + h / 2, z, { ry: yaw, keepUv: true, cast: false });
}

/** Film bag: pillowed front, crimped top and bottom. */
function pouch(lib: MaterialLibrary, batch: GeometryBatch, cell: number, x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0): void {
  const skin = (side: number): THREE.BufferGeometry => surfaceGeometry(8, 8, (u, v, out) => {
    const belly = (Math.sin(u * Math.PI) * Math.sin(Math.min(1, Math.max(0, (v - 0.07) / 0.86)) * Math.PI)) ** 0.5;
    const crimp = v < 0.08 || v > 0.92 ? Math.sin(u * 60) * 0.0015 : 0;
    out.set(side * (u - 0.5) * w * (1 - belly * 0.07), (v - 0.5) * h, side * ((d / 2) * belly + crimp + 0.001));
  });
  const front = skin(1);
  const uv = front.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setX(i, 0.125 + uv.getX(i) * 0.875);
  const back = skin(-1);
  const buv = back.getAttribute('uv');
  for (let i = 0; i < buv.count; i++) buv.setXY(i, 0.05, 0.35);
  for (const geo of [front, back]) batch.add(lib.goods('snacks'), sheetUv(geo, cell), x, y + h / 2, z, { ry: yaw, rx: -0.06, keepUv: true, cast: false });
}

/** Shelf-edge tags along local X, facing local +Z. */
function priceRail(lib: MaterialLibrary, batch: GeometryBatch, x: number, y: number, z: number, w: number, h = 0.065, shift = 0): void {
  const geo = new THREE.PlaneGeometry(w, h);
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * (w / 2) + shift);
  batch.add(lib.priceRail(), geo, x, y, z, { rx: -0.12, keepUv: true, cast: false });
}

/** One face of a gondola: blocks of identical facings, the way a shop fills a shelf. */
function stockShelf(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, medical: boolean, level: number, width: number, y: number, z: number, room: number, rnd: Rng): void {
  let x = -width / 2 + 0.06;
  let block = Math.floor(rnd() * 8);
  while (x < width / 2 - 0.2) {
    block = (block + 1 + Math.floor(rnd() * 3)) % 8;
    const facings = 2 + Math.floor(rnd() * 3);
    const drinks = !medical && level === 0;
    const kind = medical ? (block % 4 === 2 ? 'jar' : 'box') : drinks ? (block % 2 ? 'bottle' : 'can') : [0, 5, 6, 7].includes(block) ? 'pouch' : 'box';
    const w = drinks ? 0.105 : kind === 'pouch' ? 0.2 : kind === 'jar' ? 0.1 : medical ? 0.19 : 0.17;
    for (let i = 0; i < facings && x + w < width / 2 - 0.04; i++) {
      const cx = x + w / 2;
      const turn = (rnd() - 0.5) * 0.12;
      // A gap here and there where something has been sold
      if (rnd() > 0.06) {
        if (kind === 'can') for (let s = 0; s < 2; s++) drinkCan(lib, batch, cx, y + s * 0.166, z, block, { k: 1.36, yaw: turn, front: true, seg: 10 });
        else if (kind === 'bottle') drinkBottle(lib, batch, parts, cx, y, z, block, { k: 1.4, yaw: turn, front: true, seg: 10 });
        else if (kind === 'pouch') pouch(lib, batch, block, cx, y, z + 0.02, 0.19, Math.min(room - 0.05, 0.27), 0.085, turn);
        else if (kind === 'jar') {
          parts.cyl(block === 2 ? 0xf08a2c : 0xf7fbff, cx, y + 0.075, z, 0.04, 0.04, 0.15, 14);
          parts.cyl(0xffffff, cx, y + 0.165, z, 0.042, 0.042, 0.034, 14);
          batch.add(lib.goods('medicine'), sheetUv(lathe([[0.0408, 0.03], [0.0408, 0.125]], 12, Math.PI, -Math.PI / 2), block, 0.125, 1), cx, y, z, { keepUv: true, cast: false });
        } else {
          const h = medical ? 0.115 : 0.2 + (block % 3) * 0.025;
          const stack = medical ? 2 + (block % 2) : 1;
          for (let s = 0; s < stack; s++) carton(lib, batch, medical ? 'medicine' : 'snacks', block, cx, y + s * (h + 0.002), z, w * 0.93, h, medical ? 0.09 : 0.075, turn * (1 + s * 0.4));
        }
      }
      x += w;
    }
    x += 0.025;
  }
}

/** Checkout: local +Z is the clerk's side, the card reader and price display face the shopper. */
function posTerminal(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, x: number, y: number, z: number, yaw: number): void {
  const shell = 0x24282e;
  const rounded = (c: number, px: number, py: number, pz: number, w: number, h: number, d: number, o = {}): void => void parts.add(new RoundedBoxGeometry(w, h, d, 2, Math.min(w, h, d) * 0.22), c, px, py, pz, o);
  const screen = lib.canvas('pos-screen', 512, 360, (ctx, w, h) => {
    ctx.fillStyle = '#eef3f6';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#0f7a4c';
    ctx.fillRect(0, 0, w, 44);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 24px "Hiragino Sans", sans-serif';
    ctx.fillText('レジ 01   お会計', 16, 31);
    ctx.fillStyle = '#1b2126';
    ctx.font = '600 20px "Hiragino Sans", sans-serif';
    [['BAY COLA 350ml', '1.28'], ['PALM CHIPS', '2.48'], ['緑茶 500ml', '1.68'], ['CHOCO WAVE', '2.10']].forEach(([n, p], i) => {
      if (i % 2) {
        ctx.fillStyle = '#dde6ea';
        ctx.fillRect(8, 60 + i * 34, 280, 32);
      }
      ctx.fillStyle = '#1b2126';
      ctx.fillText(n, 16, 84 + i * 34);
      ctx.fillText(p, 234, 84 + i * 34);
    });
    ctx.fillStyle = '#c8141f';
    ctx.font = '900 46px "Arial Black", sans-serif';
    ctx.fillText('$7.54', 110, 300);
    for (let i = 0; i < 16; i++) {
      ctx.fillStyle = ['#3b82c4', '#f0a93a', '#2f9e78', '#d9478a'][(i * 5) % 4];
      ctx.fillRect(304 + (i % 4) * 50, 60 + Math.floor(i / 4) * 54, 44, 48);
    }
    ctx.fillStyle = '#0f7a4c';
    ctx.fillRect(304, 284, 194, 60);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 30px "Hiragino Sans", sans-serif';
    ctx.fillText('会計', 370, 326);
  }, 0.8);
  fixture(batch, parts, x, y, z, yaw, () => {
    // Cash drawer
    rounded(shell, 0, 0.055, 0, 0.44, 0.11, 0.42);
    parts.box(0x3a4047, 0, 0.055, 0.212, 0.41, 0.082, 0.006);
    parts.box(0x0e1012, 0, 0.055, 0.2155, 0.13, 0.014, 0.004);
    parts.cyl(0xc4cbd1, 0.16, 0.055, 0.216, 0.01, 0.01, 0.006, 12, { rx: Math.PI / 2 });
    // Keyboard deck, every key a cap of its own
    rounded(0x2e333a, -0.02, 0.135, 0.09, 0.36, 0.05, 0.2, { rx: 0.16 });
    for (let r = 0; r < 4; r++) for (let c = 0; c < 9; c++) {
      const tone = c > 7 ? (r === 3 ? 0x2f9e58 : r === 0 ? 0xc8352a : 0xe8b53a) : c > 4 ? 0x5a8fc4 : 0xe9edf0;
      parts.box(tone, -0.165 + c * 0.036, 0.166 - r * 0.0065 + 0.012, 0.022 + r * 0.041, 0.029, 0.014, 0.032, { rx: 0.16 });
    }
    // Screen on its arm
    parts.cyl(shell, 0, 0.19, -0.08, 0.022, 0.03, 0.2, 14);
    rounded(0x15181c, 0, 0.37, -0.05, 0.37, 0.27, 0.032, { rx: -0.3 });
    batch.add(screen, new THREE.PlaneGeometry(0.34, 0.24), 0, 0.3752, -0.0338, { rx: -0.3, keepUv: true, cast: false });
    // Shopper's display
    rounded(shell, -0.05, 0.3, -0.13, 0.22, 0.075, 0.03);
    const total = lib.canvas('pos-total', 256, 72, (ctx, w, h) => {
      ctx.fillStyle = '#021410';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#4dffc0';
      ctx.font = '700 44px Menlo, monospace';
      ctx.textAlign = 'right';
      ctx.fillText('$  7.54', w - 14, 52);
    }, 1.1);
    batch.add(total, new THREE.PlaneGeometry(0.2, 0.056), -0.05, 0.3, -0.1465, { ry: Math.PI, keepUv: true, cast: false });
    // Receipt printer and a curl of paper
    rounded(0x1b1e22, 0.33, 0.07, 0.02, 0.15, 0.14, 0.2);
    parts.box(0x0a0b0c, 0.33, 0.1415, 0.03, 0.1, 0.004, 0.012);
    const receipt = lib.canvas('receipt', 128, 320, (ctx, w, h) => {
      ctx.fillStyle = '#fbfbf7';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#2b2b2b';
      ctx.textAlign = 'center';
      ctx.font = '700 16px "Hiragino Sans", sans-serif';
      ctx.fillText('領収書', w / 2, 28);
      for (let i = 0; i < 13; i++) {
        ctx.fillRect(12, 48 + i * 18, 40 + ((i * 17) % 30), 5);
        ctx.fillRect(92, 48 + i * 18, 24, 5);
      }
      for (let i = 0; i < 26; i++) if (i % 3) ctx.fillRect(18 + i * 3.6, 286, 2, 24);
    });
    receipt.side = THREE.DoubleSide;
    batch.add(receipt, surfaceGeometry(1, 12, (u, v, out) => {
      const a = v * 2.1;
      out.set((u - 0.5) * 0.085, 0.14 + Math.sin(a) * 0.1, 0.03 + (1 - Math.cos(a)) * 0.065);
    }), 0.33, 0, 0, { keepUv: true });
    // Card reader, tilted up to the shopper
    rounded(0x1d2126, -0.34, 0.06, -0.12, 0.095, 0.03, 0.17, { rx: 0.5 });
    parts.cyl(shell, -0.34, 0.02, -0.1, 0.035, 0.045, 0.04, 16);
    batch.add(lib.emissive(0x9fe0ff, 0.7), new THREE.PlaneGeometry(0.066, 0.046), -0.34, 0.1, -0.1535, { rx: -Math.PI / 2 + 0.5, cast: false });
    for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) parts.box(r === 3 ? [0xc8352a, 0xe8b53a, 0x2f9e58][c] : 0xdfe4e8, -0.362 + c * 0.022, 0.0775 - (r - 1) * 0.0098, -0.122 + r * 0.018, 0.016, 0.008, 0.012, { rx: 0.5 });
    // Barcode scanner in its cradle
    parts.cyl(shell, -0.33, 0.012, 0.13, 0.05, 0.055, 0.024, 18);
    parts.cyl(0x3a4047, -0.33, 0.1, 0.13, 0.012, 0.014, 0.18, 10);
    rounded(0xe9edf0, -0.33, 0.215, 0.115, 0.062, 0.05, 0.12, { rx: 0.35 });
    rounded(0x24282e, -0.33, 0.145, 0.155, 0.032, 0.13, 0.036, { rx: -0.25 });
    batch.box(lib.emissive(0xff1f1f, 2), -0.33, 0.1965, 0.057, 0.046, 0.022, 0.004, { rx: 0.35, cast: false });
  });
}

/** Bean-to-cup machine; local +Z faces the customer. */
function coffeeMachine(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, x: number, y: number, z: number, yaw: number): void {
  const steel = lib.plate(0xc9d0d6, 0.3);
  const front = lib.canvas('coffee-front', 320, 200, (ctx, w, h) => {
    ctx.fillStyle = '#1c0f08';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#f3d9a2';
    ctx.textAlign = 'center';
    ctx.font = '900 34px "Arial Black", sans-serif';
    ctx.fillText('PALM COFFEE', w / 2, 44);
    ['ブレンド', 'ラテ', 'アイス'].forEach((t, i) => {
      ctx.fillStyle = ['#d9a441', '#e8cfa6', '#7fc4e8'][i];
      ctx.beginPath();
      ctx.arc(62 + i * 98, 112, 34, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1c0f08';
      ctx.font = '800 17px "Hiragino Sans", sans-serif';
      ctx.fillText(t, 62 + i * 98, 118);
    });
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 20px "Hiragino Sans", sans-serif';
    ctx.fillText('挽きたて  $1.50', w / 2, 182);
  }, 0.7);
  fixture(batch, parts, x, y, z, yaw, () => {
    const box = (m: THREE.Material, px: number, py: number, pz: number, w: number, h: number, d: number): void => void batch.add(m, new RoundedBoxGeometry(w, h, d, 2, 0.012), px, py, pz);
    const black = lib.flat(0x17191c, 0.35, 0.2);
    box(steel, 0, 0.03, 0.02, 0.38, 0.06, 0.46);
    box(black, 0, 0.3, -0.11, 0.38, 0.5, 0.2);
    box(steel, 0, 0.46, 0.05, 0.38, 0.2, 0.34);
    batch.add(front, new THREE.PlaneGeometry(0.3, 0.1875), 0, 0.458, 0.2215, { keepUv: true, cast: false });
    for (let i = 0; i < 9; i++) parts.box(0x0c0d0e, -0.14 + i * 0.035, 0.0625, 0.14, 0.02, 0.004, 0.16);
    // Spouts over a cup, and the bean hopper on top
    for (const s of [-1, 1]) batch.cyl(steel, s * 0.022, 0.33, 0.13, 0.009, 0.007, 0.06, 12);
    batch.add(lib.glass(0xcfd8dc, 0.35), new THREE.CylinderGeometry(0.13, 0.085, 0.16, 24, 1, true), 0, 0.64, -0.02, { cast: false });
    batch.cyl(lib.flat(0x3a1f10, 0.55), 0, 0.615, -0.02, 0.112, 0.085, 0.1, 24);
    batch.cyl(black, 0, 0.73, -0.02, 0.135, 0.135, 0.018, 24);
    parts.add(lathe([[0.024, 0], [0.027, 0.002], [0.036, 0.09], [0.0375, 0.092]], 20), 0xf7f3ea, 0, 0.065, 0.13);
    batch.cyl(lib.flat(0x2a1208, 0.2), 0, 0.145, 0.13, 0.034, 0.034, 0.002, 20, { cast: false });
    // Spare cups and lids alongside
    for (let i = 0; i < 7; i++) parts.cyl(i % 7 ? 0xf7f3ea : 0xc8742c, 0.25, 0.05 + i * 0.026, 0.06, 0.039, 0.033, 0.03, 18);
    for (let i = 0; i < 5; i++) parts.cyl(0x20242a, 0.25, 0.012 + i * 0.012, -0.06, 0.04, 0.04, 0.009, 18);
  });
}

/** Reach-in cooler. Local +Z faces the aisle. */
function drinkCooler(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, x: number, z: number, index: number): void {
  fixture(batch, parts, x, 0, z, 0, () => {
    const steel = lib.plate(0xc3cbd1, 0.3);
    for (const s of [-1, 1]) parts.box(0xdfe5e8, s * 0.985, 1.25, 0.1, 0.07, 2.5, 0.7);
    parts.box(0xdfe5e8, 0, 0.13, 0.1, 1.92, 0.26, 0.7);
    parts.box(0xdfe5e8, 0, 2.42, 0.1, 1.92, 0.16, 0.7);
    parts.box(0xf4f8fa, 0, 1.25, -0.2, 1.92, 2.5, 0.08);
    for (let i = 0; i < 12; i++) parts.box(0x3a4148, -0.8 + i * 0.145, 0.12, 0.452, 0.1, 0.1, 0.008);
    batch.box(lib.emissive(0xb4d4e4, 0.22), 0, 1.3, -0.15, 1.84, 2.1, 0.02, { cast: false });
    for (const s of [-1, 1]) batch.box(lib.emissive(0xf2fbff, 1), s * 0.93, 1.3, 0.34, 0.025, 2.08, 0.03, { cast: false });
    const shelves = 5;
    const pitch = 0.415;
    for (let l = 0; l < shelves; l++) {
      const y = 0.285 + l * pitch;
      parts.box(0xb8c2c8, 0, y - 0.012, 0.1, 1.84, 0.018, 0.46);
      priceRail(lib, batch, 0, y - 0.01, 0.342, 1.84, 0.05, ((index * 3 + l) % 10) / 10);
      const pet = (l + index) % 2 === 0;
      for (let k = 0; k < 14; k++) {
        const cx = -0.84 + k * 0.1292;
        // Facings of three or four, then the next brand
        const cell = (Math.floor(k / 3.5) * 3 + l * 2 + index * 5) % DRINK_CELLS;
        if (pet) drinkBottle(lib, batch, parts, cx, y, 0.24, cell, { k: 1.5, front: true, seg: 10 });
        else for (let n = 0; n < 2; n++) drinkCan(lib, batch, cx, y + n * 0.183, 0.24, cell, { k: 1.5, front: true, seg: 10 });
      }
    }
    // Two glass doors with gaskets and tube handles
    batch.box(lib.glass(0xbfe4ee, 0.06, 0.4), 0, 1.3, 0.425, 1.86, 2.12, 0.016, { cast: false });
    for (const px of [-0.935, -0.022, 0.022, 0.935]) batch.box(steel, px, 1.3, 0.43, 0.04, 2.16, 0.045);
    for (const py of [0.24, 2.36]) batch.box(steel, 0, py, 0.43, 1.9, 0.045, 0.045);
    for (const s of [-1, 1]) {
      batch.cyl(steel, s * 0.085, 1.3, 0.5, 0.013, 0.013, 0.66, 14);
      for (const py of [1.0, 1.6]) batch.cyl(steel, s * 0.085, py, 0.475, 0.009, 0.009, 0.06, 10, { rx: Math.PI / 2 });
    }
  });
}

/* ------------------------------------------------------------------ */
/* Soft furnishings and table-top things                               */
/* ------------------------------------------------------------------ */

const step = (lo: number, hi: number, v: number): number => {
  const k = clamp01((v - lo) / (hi - lo));
  return k * k * (3 - 2 * k);
};

interface DrapeShape {
  /** Width of the flat top along X, and how far the cloth hangs down each side. */
  top: number;
  drop: number;
  /** Extent along Z. */
  z0: number;
  z1: number;
  y: number;
  /** Radius the cloth takes over the edge. */
  edge: number;
  /** Height of the soft filling between folds, and depth of the hanging folds. */
  loft: number;
  fold: number;
  phase: number;
  /** Lets the far end sink by this much (tucked in at the foot). */
  tuck?: number;
  tile?: number;
}

/** Cloth laid over a long block: puffed and creased on top, hanging in folds down both sides. */
function drape(d: DrapeShape, cols = 72, rows = 44): THREE.BufferGeometry {
  const half = d.top / 2;
  const quarter = (d.edge * Math.PI) / 2;
  const tile = d.tile ?? 1;
  return surfaceGeometry(cols, rows, (u, v, out) => {
    const s = (u - 0.5) * (d.top + 2 * d.drop);
    const side = Math.sign(s);
    const z = d.z1 + (d.z0 - d.z1) * v;
    const over = Math.max(0, Math.abs(s) - half);
    const hang = step(0, d.drop, over);
    const a = Math.min(over, quarter) / d.edge;
    const below = Math.max(0, over - quarter);
    // Long diagonal creases, a few short ones, and the puff of the filling
    const q = s * 1.7 + z * 2.6 + d.phase;
    const crease = Math.abs(Math.sin(q * 1.9 + Math.sin(z * 3.1 + d.phase) * 0.9)) ** 0.6 * 0.5
      + Math.abs(Math.sin(s * 4.3 - z * 3.4 + d.phase * 2)) ** 0.7 * 0.3 + Math.sin(s * 9 + z * 7 + d.phase) * 0.08;
    const rim = step(0, 0.1, v) * step(1, 0.9, v);
    const lift = d.loft * (0.35 + 0.65 * crease) * (0.25 + 0.75 * rim) * (1 - hang * 0.7);
    const wave = Math.sin(z * 11 + d.phase) * 0.6 + Math.sin(z * 23 + d.phase * 3 + side) * 0.4;
    const out2 = d.edge * Math.sin(a) + lift * Math.sin(a) + hang * d.fold * (0.9 + wave);
    const y = d.y + lift * Math.cos(a) - d.edge * (1 - Math.cos(a)) - below * (1 + 0.07 * Math.sin(z * 5 + d.phase)) - (d.tuck ?? 0) * step(0.04, 0, v);
    out.set(side * (Math.min(Math.abs(s), half) + out2), y, z);
  }, false, [(d.top + 2 * d.drop) * tile, Math.abs(d.z1 - d.z0) * tile]);
}

/** Stuffed cushion lying flat, pinched at the corners; `dent` is where a head has been. */
function cushionGeometry(w: number, d: number, h: number, dent = 0, tile: [number, number] = [1, 1]): THREE.BufferGeometry[] {
  const face = (up: number): THREE.BufferGeometry => surfaceGeometry(26, 20, (u, v, out) => {
    const s = (u - 0.5) * 2;
    const t = (v - 0.5) * 2;
    const swell = ((1 - s ** 4) * (1 - t ** 4)) ** 0.42;
    const ears = 1 - 0.075 * (1 - Math.abs(s) ** 3) * Math.abs(t) ** 6;
    const waist = 1 - 0.075 * (1 - Math.abs(t) ** 3) * Math.abs(s) ** 6;
    const pull = 0.035 * Math.sin(Math.atan2(t, s) * 12) * Math.max(Math.abs(s), Math.abs(t)) ** 3;
    const hollow = up > 0 ? dent * Math.exp(-((s * 1.5) ** 2) - ((t + 0.1) * 1.7) ** 2) : 0;
    out.set((s * w * waist) / 2, up * (h / 2) * (swell * (1 + pull) - hollow), (-up * t * d * ears) / 2);
  }, false, tile);
  return [face(1), face(-1)];
}

/** Cord along a closed rounded rectangle in the XZ plane. */
function piping(w: number, d: number, corner: number, r: number): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  for (const [sx, sz, a0] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]] as const) for (let i = 0; i <= 4; i++) {
    const a = (a0 + i / 4) * (Math.PI / 2);
    pts.push(new THREE.Vector3(sx * (w / 2 - corner) + Math.cos(a) * corner, 0, sz * (d / 2 - corner) + Math.sin(a) * corner));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.15), 80, r, 6, true);
}

function mug(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, x: number, y: number, z: number, color: number, yaw: number, k = 1.2): void {
  parts.at(x, y, z, yaw, () => {
    const r = 0.04 * k;
    const h = 0.095 * k;
    parts.add(lathe([[0, 0.002], [r * 0.82, 0], [r * 0.94, h * 0.05], [r, h * 0.2], [r, h * 0.96], [r * 0.97, h], [r * 0.9, h * 0.97], [r * 0.88, h * 0.3]], 26), color, 0, 0, 0);
    const handle = new THREE.TorusGeometry(h * 0.3, r * 0.14, 8, 18, Math.PI * 1.1);
    handle.rotateZ(-Math.PI * 0.55);
    parts.add(handle, color, r * 0.98, h * 0.52, 0);
  });
  batch.cyl(lib.flat(0x2b1408, 0.12), x, y + 0.095 * k * 0.84, z, 0.04 * k * 0.885, 0.04 * k * 0.885, 0.002, 24, { cast: false });
}

/** Sheet of paper with lifted corners; centred on the origin, top of the print at -Z. */
function paperSheet(w: number, d: number, curl: number): THREE.BufferGeometry {
  return surfaceGeometry(14, 14, (u, v, out) => {
    const s = (u - 0.5) * 2;
    const t = (v - 0.5) * 2;
    out.set((s * w) / 2, 0.002 + curl * (Math.abs(s * t) ** 5) + 0.0016 * Math.abs(Math.sin(t * 4.7)), (-t * d) / 2);
  });
}

/** Delivery box, lid up, two slices gone and a third on its way. Hinge at local -Z. */
function pizzaBox(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, x: number, y: number, z: number, yaw: number, size = 0.46): void {
  const card = 0xc99a62;
  const inner = 0xdcb98a;
  fixture(batch, parts, x, y, z, yaw, () => {
    parts.box(inner, 0, 0.004, 0, size, 0.008, size);
    for (const s of [-1, 1]) {
      parts.box(card, s * (size / 2), 0.02, 0, 0.005, 0.04, size);
      parts.box(card, 0, 0.02, s * (size / 2), size, 0.04, 0.005);
    }
    // Lid leaning back past vertical
    const lid = lib.canvas('pizza-lid', 256, 256, (ctx, w, h) => {
      ctx.fillStyle = '#dcb98a';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(140,86,34,0.22)';
      for (let i = 0; i < 9; i++) {
        ctx.beginPath();
        ctx.arc(60 + ((i * 53) % 140), 50 + ((i * 37) % 160), 9 + (i % 4) * 8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#b3261a';
      ctx.textAlign = 'center';
      ctx.font = 'italic 900 34px "Arial Black", sans-serif';
      ctx.fillText('SLICE', w / 2, 116);
      ctx.fillText('OF PALM', w / 2, 154);
    });
    const tilt = 0.28;
    const hinge = -size / 2;
    const ly = 0.04 + (Math.cos(tilt) * size) / 2;
    const lz = hinge - (Math.sin(tilt) * size) / 2;
    parts.box(card, 0, ly, lz - 0.004, size, size, 0.005, { rx: -tilt });
    batch.add(lid, new THREE.PlaneGeometry(size * 0.985, size * 0.985), 0, ly, lz, { rx: -tilt, keepUv: true, cast: false });
    for (const s of [-1, 1]) parts.box(card, s * (size / 2), ly + 0.005, lz + 0.018, 0.005, size, 0.04, { rx: -tilt });
    const r = size * 0.44;
    for (let i = 0; i < 8; i++) {
      if (i === 5 || i === 6) continue;
      const a0 = (i * Math.PI) / 4 + 0.012;
      const mid = a0 + Math.PI / 8;
      const pulled = i === 7 ? 0.045 : 0.004;
      const ox = Math.cos(mid) * pulled;
      const oz = -Math.sin(mid) * pulled;
      const top = new THREE.CircleGeometry(r, 8, a0, Math.PI / 4 - 0.024);
      batch.add(lib.pizza(), top, ox, 0.0235, oz, { rx: -Math.PI / 2, keepUv: true, cast: false });
      const crust = new THREE.TorusGeometry(r * 0.965, r * 0.062, 7, 9, Math.PI / 4 - 0.024);
      crust.rotateZ(a0);
      parts.add(crust, 0xc78a48, ox, 0.0225, oz, { rx: -Math.PI / 2 });
      for (const e of [a0, a0 + Math.PI / 4 - 0.024]) parts.box(0xe6c486, ox + Math.cos(e) * r * 0.5, 0.0155, oz - Math.sin(e) * r * 0.5, r, 0.014, 0.002, { ry: e });
    }
  });
}

function pushpin(parts: PartBuilder, x: number, y: number, z: number, color: number): void {
  parts.cyl(0xd4dadf, x, y + 0.006, z, 0.0012, 0.0006, 0.012, 6);
  parts.cyl(color, x, y + 0.014, z, 0.009, 0.011, 0.004, 12);
  parts.cyl(color, x, y + 0.023, z, 0.006, 0.005, 0.016, 12);
  parts.cyl(color, x, y + 0.033, z, 0.009, 0.007, 0.005, 12);
}

function notebook(parts: PartBuilder, x: number, y: number, z: number, yaw: number, cover: number): void {
  parts.at(x, y, z, yaw, () => {
    parts.box(cover, 0, 0.0015, 0, 0.16, 0.003, 0.22);
    parts.box(0xf6f2e6, 0.002, 0.009, 0, 0.152, 0.012, 0.212);
    parts.box(cover, 0, 0.0165, 0, 0.16, 0.003, 0.22);
    parts.box(0x16181b, 0.062, 0.0185, 0, 0.007, 0.001, 0.22);
    parts.box(0xf0e6cc, -0.01, 0.0185, -0.04, 0.08, 0.001, 0.045);
    for (let i = 0; i < 14; i++) parts.add(new THREE.TorusGeometry(0.0085, 0.0011, 5, 12), 0xc4cbd1, -0.08, 0.009, -0.098 + i * 0.0151);
    parts.cyl(0x1f4fa0, 0.03, 0.022, 0.03, 0.004, 0.004, 0.13, 10, { rx: Math.PI / 2, rz: 0.5 });
    parts.cyl(0xd4dadf, 0.0605, 0.022, 0.0875, 0.0012, 0.0038, 0.014, 8, { rx: -Math.PI / 2, rz: 0.5 });
  });
}

/** Hardwood double bed, made up and slept in. Local -Z is the head. */
function buildBed(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, sx: number, sz: number): void {
  const wood = lib.surface('wood', 0x7a4a2c, 0.5);
  const dark = lib.surface('wood', 0x5a3320, 0.5);
  const sheet = lib.textile('sheet');
  const plank = (m: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number, r = 0.014): void => void batch.add(m, new RoundedBoxGeometry(w, h, d, 2, r), x, y, z);
  const head = -sz / 2;
  const foot = sz / 2;

  // Headboard: posts with turned finials, three raised panels in a bevelled frame, moulded top rail
  for (const s of [-1, 1]) {
    plank(wood, s * (sx / 2 + 0.02), 0.72, head - 0.04, 0.13, 1.44, 0.13, 0.02);
    batch.add(dark, lathe([[0.05, 0], [0.066, 0.02], [0.04, 0.04], [0.03, 0.055], [0.058, 0.1], [0.05, 0.145], [0.018, 0.17], [0, 0.175]], 22), s * (sx / 2 + 0.02), 1.44, head - 0.04);
    plank(wood, s * (sx / 2 + 0.02), 0.31, foot - 0.02, 0.12, 0.62, 0.12, 0.02);
    batch.add(dark, lathe([[0.046, 0], [0.06, 0.016], [0.036, 0.034], [0.05, 0.07], [0, 0.105]], 20), s * (sx / 2 + 0.02), 0.62, foot - 0.02);
    plank(wood, s * (sx / 2 - 0.09), 0.27, 0, 0.06, 0.22, sz - 0.1);
  }
  plank(wood, 0, 0.82, head - 0.05, sx - 0.02, 0.98, 0.05);
  plank(wood, 0, 1.34, head - 0.04, sx + 0.02, 0.12, 0.09, 0.02);
  batch.add(dark, new RoundedBoxGeometry(sx + 0.1, 0.045, 0.14, 3, 0.02), 0, 1.415, head - 0.04);
  for (let i = -1; i <= 1; i++) {
    const w = (sx - 0.28) / 3 - 0.06;
    plank(dark, i * ((sx - 0.2) / 3), 0.98, head - 0.022, w + 0.07, 0.56, 0.016, 0.007);
    batch.add(wood, new RoundedBoxGeometry(w, 0.48, 0.05, 4, 0.022), i * ((sx - 0.2) / 3), 0.98, head - 0.01);
  }
  plank(wood, 0, 0.34, foot - 0.02, sx - 0.06, 0.42, 0.05);
  batch.add(dark, new RoundedBoxGeometry(sx - 0.02, 0.05, 0.1, 3, 0.02), 0, 0.565, foot - 0.02);

  // Mattress with a tufted border and corded edges
  const mw = sx - 0.14;
  const ml = sz - 0.16;
  batch.add(sheet, new RoundedBoxGeometry(mw, 0.28, ml, 4, 0.07), 0, 0.44, 0);
  for (const y of [0.345, 0.545]) parts.add(piping(mw + 0.008, ml + 0.008, 0.08, 0.0095), 0xdfe4ea, 0, y, 0);
  for (const s of [-1, 1]) for (let i = 0; i < 9; i++) parts.sphere(0xd3dae2, s * (mw / 2 + 0.002), 0.445, head + 0.35 + i * 0.36, 0.014, 0.5, 1, 1, 8);

  // Pillows lean on the headboard, their cases open towards the outside
  const pillow = (x: number, yaw: number, rx: number): void => {
    batch.at(x, 0.7, head + 0.42, yaw, () => {
      for (const geo of cushionGeometry(1.02, 0.66, 0.27, 0.34, [1, 0.7])) batch.add(sheet, geo, 0, 0, 0, { rx, keepUv: true });
    });
    parts.at(x, 0.7, head + 0.42, yaw, () => {
      parts.add(piping(0.965, 0.605, 0.05, 0.0065), 0xe2e6ec, 0, 0, 0, { rx });
      const out = Math.sign(x);
      for (const o of [0.4, 0.412]) {
        const pts = Array.from({ length: 13 }, (_, i) => {
          const t = (i / 6 - 1) * 0.94;
          const sAt = (o * 2) / 1.02;
          return new THREE.Vector3(out * o, 0.135 * ((1 - sAt ** 4) * (1 - t ** 4)) ** 0.42 + 0.0025, t * 0.32);
        });
        parts.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 26, 0.0022, 5), 0xb9c2cf, 0, 0, 0, { rx });
      }
    });
  };
  pillow(-sx * 0.235, 0.07, 0.42);
  pillow(sx * 0.235, -0.1, 0.36);

  // Duvet, turned down at the chest to show its lining, and the knitted throw across the foot
  const over = { top: mw - 0.08, y: 0.585, edge: 0.1, fold: 0.03, phase: 0.6 };
  batch.add(lib.textile('duvet'), drape({ ...over, drop: 0.38, z0: head + 1.02, z1: foot - 0.045, loft: 0.1, tuck: 0.12, tile: 0.9 }, 96, 72), 0, 0, 0, { keepUv: true });
  const cuff = drape({ ...over, drop: 0.36, z0: head + 0.93, z1: head + 1.36, loft: 0.07, y: 0.64, edge: 0.125 }, 84, 14);
  batch.add(lib.textile('sheet'), cuff, 0, 0, 0, { keepUv: true });
  parts.add(new THREE.CapsuleGeometry(0.035, mw - 0.14, 6, 14), 0xf2f3f4, 0, 0.662, head + 0.95, { rz: Math.PI / 2 });
  const wrap = { ...over, drop: 0.44, z0: foot - 1.16, z1: foot - 0.42, loft: 0.095, y: 0.612, edge: 0.135, fold: 0.032, tile: 1.35 };
  batch.add(lib.textile('throw'), drape(wrap, 84, 26), 0, 0, 0, { keepUv: true });
  for (const s of [-1, 1]) for (let i = 0; i < 26; i++) {
    const z = wrap.z0 + 0.012 + (i / 25) * (wrap.z1 - wrap.z0 - 0.024);
    const wave = Math.sin(z * 11 + wrap.phase) * 0.6 + Math.sin(z * 23 + wrap.phase * 3 + s) * 0.4;
    parts.cyl(0xf0e0bc, s * (mw / 2 - 0.04 + 0.135 + 0.032 * (0.9 + wave)), 0.195 - 0.022 * Math.sin(z * 5 + wrap.phase), z, 0.004, 0.0065, 0.075, 5, { rz: Math.sin(i * 5) * 0.16 });
  }
}

/** Night table: clock, water, a paperback and a lamp with a linen shade. Local +Z faces the room. */
function buildNightstand(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, x: number, y: number, z: number, yaw: number): void {
  const wood = lib.surface('wood', 0x7a4a2c, 0.5);
  const dark = lib.surface('wood', 0x5a3320, 0.5);
  fixture(batch, parts, x, y, z, yaw, () => {
    for (const a of [-1, 1]) for (const b of [-1, 1]) batch.cyl(dark, a * 0.25, 0.08, b * 0.2, 0.026, 0.017, 0.16, 12);
    batch.add(wood, new RoundedBoxGeometry(0.6, 0.42, 0.5, 2, 0.014), 0, 0.37, 0);
    batch.add(dark, new RoundedBoxGeometry(0.68, 0.04, 0.58, 3, 0.016), 0, 0.6, 0);
    for (const dy of [0.265, 0.465]) {
      batch.add(wood, new RoundedBoxGeometry(0.53, 0.175, 0.03, 3, 0.011), 0, dy, 0.252);
      parts.sphere(0xc9a04c, 0, dy, 0.283, 0.019, 1, 1, 0.8, 14);
      parts.cyl(0xc9a04c, 0, dy, 0.27, 0.012, 0.016, 0.012, 12, { rx: Math.PI / 2 });
    }
    const top = 0.62;
    // Alarm clock
    parts.add(new RoundedBoxGeometry(0.21, 0.088, 0.085, 3, 0.016), 0x17191c, 0.02, top + 0.044, 0.15, { ry: -0.2 });
    const led = lib.ledPrint('alarm-clock', 320, 112, [['02', 0.08], ['47', 0.56]]);
    batch.at(0.02, top + 0.045, 0.15, -0.2, () => {
      batch.add(led, new THREE.PlaneGeometry(0.17, 0.0595), 0, 0, 0.0432, { keepUv: true, cast: false });
      for (const k of [-1, 1]) batch.box(lib.emissive(0xff2a1c, 1.5), 0.0015, k * 0.0105, 0.0436, 0.004, 0.005, 0.001, { cast: false });
    });
    // Water glass
    const gx = 0.245;
    batch.add(lib.glass(0xe6f6fb, 0.3), lathe([[0, 0.004], [0.029, 0.002], [0.031, 0.01], [0.037, 0.125], [0.0355, 0.125], [0.03, 0.014], [0, 0.012]], 26), gx, top, 0.12, { cast: false });
    batch.add(lib.liquid(0xcfeaf2, 0.45), lathe([[0, 0.013], [0.0295, 0.014], [0.0335, 0.085], [0, 0.085]], 24), gx, top, 0.12, { cast: false });
    // Paperback, face down on its pages
    parts.at(-0.19, top, 0.13, 0.35, () => {
      parts.box(0xf3ead2, 0, 0.018, 0, 0.128, 0.03, 0.19);
      for (const dy of [0.0015, 0.0345]) parts.box(0x9b2c2c, -0.001, dy, 0, 0.136, 0.003, 0.196);
      parts.box(0x9b2c2c, -0.0685, 0.018, 0, 0.003, 0.036, 0.196);
      parts.box(0xf0c860, 0.006, 0.0365, -0.04, 0.09, 0.001, 0.03);
      parts.box(0xf0c860, 0.006, 0.0365, 0.05, 0.06, 0.001, 0.008);
      parts.box(0xd8453a, 0.03, 0.017, 0.1, 0.012, 0.001, 0.05);
    });
    // Lamp
    const lx = -0.06;
    const lz = -0.1;
    batch.add(lib.lacquer(0x2f6f78), lathe([[0, 0], [0.07, 0], [0.074, 0.012], [0.05, 0.03], [0.07, 0.075], [0.078, 0.12], [0.06, 0.17], [0.026, 0.205], [0.018, 0.23]], 30), lx, top, lz);
    parts.cyl(0xc9a04c, lx, top + 0.255, lz, 0.008, 0.008, 0.06, 10);
    const linen = lib.canvas('lamp-linen', 512, 192, (ctx, w, h, rnd) => {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#f0c98c');
      g.addColorStop(0.55, '#ffe6b4');
      g.addColorStop(1, '#eec07c');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < w; i += 3) {
        ctx.fillStyle = `rgba(112,66,24,${0.05 + rnd() * 0.12})`;
        ctx.fillRect(i, 0, 1, h);
        if (i < h) ctx.fillRect(0, i, w, 1);
      }
    }, 1.05);
    linen.side = THREE.DoubleSide;
    batch.add(linen, new THREE.CylinderGeometry(0.115, 0.185, 0.22, 36, 1, true), lx, top + 0.39, lz, { keepUv: true, cast: false });
    for (const [r, dy] of [[0.1155, 0.5], [0.1855, 0.28]]) parts.add(new THREE.TorusGeometry(r, 0.0035, 6, 36), 0xe8d2a6, lx, top + dy, lz, { rx: Math.PI / 2 });
  });
}

/** Three-seater in woven wool. Local +Z is the seat front. */
function buildSofa(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, w: number, d: number): void {
  const wool = lib.textile('sofa');
  const cord = 0x39445a;
  const pad = (x: number, y: number, z: number, sx: number, sy: number, sz: number, r: number, o = {}): void => void batch.add(wool, new RoundedBoxGeometry(sx, sy, sz, 4, r), x, y, z, o);
  const arm = 0.26;
  for (const s of [-1, 1]) for (const k of [-1, 1]) {
    batch.cyl(lib.surface('wood', 0x8a5a36, 0.5), s * (w / 2 - 0.17), 0.065, k * (d / 2 - 0.15), 0.034, 0.018, 0.13, 14, { rz: s * 0.14, rx: -k * 0.14 });
  }
  pad(0, 0.215, 0.02, w - 0.04, 0.19, d - 0.06, 0.035);
  pad(0, 0.52, -d / 2 + 0.14, w - 0.06, 0.62, 0.25, 0.09, { rx: -0.07 });
  for (const s of [-1, 1]) {
    pad(s * (w / 2 - arm / 2), 0.41, 0.01, arm, 0.44, d - 0.03, 0.085);
    parts.add(piping(arm - 0.03, d - 0.09, 0.09, 0.0075), cord, s * (w / 2 - arm / 2), 0.585, 0.01);
  }
  const seats = 3;
  const inner = w - arm * 2 - 0.02;
  const each = inner / seats;
  for (let i = 0; i < seats; i++) {
    const x = (i - 1) * each;
    pad(x, 0.395, 0.13, each - 0.012, 0.19, d - 0.36, 0.06);
    for (const y of [0.345, 0.452]) parts.add(piping(each - 0.02, d - 0.368, 0.06, 0.0075), cord, x, y, 0.13);
    pad(x, 0.67, -0.19 + (i % 2) * 0.008, each - 0.016, 0.42, 0.2, 0.085, { rx: -0.2, rz: (i - 1) * -0.012 });
    parts.add(piping(each - 0.03, 0.4, 0.09, 0.0075).rotateX(Math.PI / 2 - 0.2), cord, x, 0.685, -0.094 + (i % 2) * 0.008);
    for (const sx of [-1, 1]) parts.sphere(cord, x + sx * each * 0.2, 0.685, -0.092 + (i % 2) * 0.008, 0.016, 1, 1, 0.55, 10);
  }
  // Accent cushions, one print and one plain, tipped into the corners
  const accent = (x: number, y: number, z: number, rx: number, rz: number, mat: THREE.Material, trim: number, size: number): void => {
    for (const geo of cushionGeometry(size, size, 0.2, 0.1)) batch.add(mat, geo, x, y, z, { rx, rz, keepUv: true });
    parts.add(piping(size * 0.955, size * 0.955, 0.04, 0.008), trim, x, y, z, { rx, rz });
  };
  accent(-w / 2 + arm + 0.25, 0.7, 0.03, 1.12, 0.3, lib.textile('cushion'), 0x1f6f78, 0.46);
  accent(w / 2 - arm - 0.27, 0.69, 0.0, 1.16, -0.24, lib.textile('throw'), 0xf0e0bc, 0.42);
  accent(w / 2 - arm - 0.6, 0.675, 0.07, 1.0, 0.1, lib.textile('cushion'), 0xc8553d, 0.38);
  // Throw over the left armrest
  const shawl = { top: arm - 0.1, drop: 0.36, z0: -0.16, z1: 0.36, y: 0.642, edge: 0.055, loft: 0.016, fold: 0.016, phase: 1.3, tile: 1.4 };
  batch.add(lib.textile('throw'), drape(shawl, 60, 22), -(w / 2 - arm / 2), 0, 0, { keepUv: true });
  for (const s of [-1, 1]) for (let i = 0; i < 18; i++) parts.cyl(0xf0e0bc, -(w / 2 - arm / 2) + s * 0.155, 0.285, shawl.z0 + 0.01 + i * 0.0295, 0.0035, 0.0055, 0.06, 5, { rz: Math.sin(i * 7) * 0.15 });
}

/** Everything left on the coffee table; origin on its top, local axes as the world's. */
function dressCoffeeTable(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, x: number, y: number, z: number): void {
  fixture(batch, parts, x, y, z, 0, () => {
    const yaw = 0.16;
    batch.add(lib.blueprint(), paperSheet(0.6, 0.8, 0.05), -0.16, 0, -0.38, { ry: yaw, keepUv: true });
    const pin = (px: number, pz: number, c: number): void => pushpin(parts, -0.16 + px * Math.cos(yaw) + pz * Math.sin(yaw), 0.002, -0.38 - px * Math.sin(yaw) + pz * Math.cos(yaw), c);
    pin(-0.02, -0.18, 0xe0301e);
    pin(0.19, 0.2, 0xf2b62c);
    pin(-0.17, -0.17, 0x2f6fd0);
    pin(0.02, 0.1, 0xe0301e);
    mug(lib, batch, parts, 0.34, 0, -0.52, 0xf4ede0, -0.5);
    mug(lib, batch, parts, -0.42, 0, 0.16, 0x2f6f86, 2.4);
    pizzaBox(lib, batch, parts, 0.1, 0, 0.5, Math.PI / 2 + 0.22, 0.5);
    drinkCan(lib, batch, 0.42, 0, -0.14, DRINK.cola, { k: 1.25, yaw: -1.9, seg: 28 });
    drinkCan(lib, batch, 0.3, 0.0415, 0.02, DRINK.volt, { k: 1.25, yaw: 0.4, seg: 28 });
    notebook(parts, -0.44, 0, 0.5, 0.35, 0x23272e);
  });
}

/** Working side of the desk around the laptop; origin on the desk top, local +Z towards the chair. */
function dressDesk(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, x: number, y: number, z: number): void {
  fixture(batch, parts, x, y, z, 0, () => {
    batch.add(lib.blueprint(), paperSheet(0.48, 0.64, 0.035), -0.92, 0, 0.16, { ry: 0.24, keepUv: true });
    pushpin(parts, -0.98, 0.002, 0.02, 0xe0301e);
    pushpin(parts, -0.8, 0.002, 0.3, 0xf2b62c);
    mug(lib, batch, parts, -0.55, 0, -0.34, 0xd7563f, -2.4);
    notebook(parts, 1.06, 0, 0.3, -0.22, 0x7a2f2a);
    drinkCan(lib, batch, 0.86, 0, -0.26, DRINK.volt, { k: 1.25, yaw: 0.2, seg: 28 });
    drinkBottle(lib, batch, parts, 1.06, 0, -0.38, DRINK.tea, { k: 1.25, yaw: -0.3, seg: 24 });
    // Mouse on its pad, cable back to the laptop
    parts.add(new RoundedBoxGeometry(0.26, 0.006, 0.22, 2, 0.0028), 0x1c2733, 0.66, 0.003, 0.2);
    parts.box(0x36c6ff, 0.66, 0.0064, 0.302, 0.25, 0.0008, 0.003);
    const shell = new THREE.SphereGeometry(0.036, 24, 14, 0, TAU, 0, Math.PI / 2);
    shell.scale(0.86, 0.92, 1.5);
    parts.add(shell, 0x2b3138, 0.66, 0.0065, 0.2, { ry: 0.12 });
    parts.box(0x0c0e10, 0.6566, 0.036, 0.168, 0.0012, 0.006, 0.05, { ry: 0.12 });
    parts.add(new THREE.TorusGeometry(0.0085, 0.0045, 7, 16), 0x59c8ff, 0.6548, 0.0335, 0.166, { ry: Math.PI / 2 + 0.12 });
    const cable = new THREE.CatmullRomCurve3([new THREE.Vector3(0.652, 0.016, 0.148), new THREE.Vector3(0.64, 0.006, 0.05), new THREE.Vector3(0.54, 0.005, -0.06), new THREE.Vector3(0.42, 0.014, -0.02)]);
    parts.add(new THREE.TubeGeometry(cable, 26, 0.0028, 6), 0x15181b, 0, 0, 0);
  });
}

function buildProp(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, b: EnterableBuildingSpec, p: InteriorPropSpec, rnd: Rng): void {
  const { x, y, z } = p.pos;
  const { x: sx, y: sy, z: sz } = p.size;
  const top = y + sy / 2;
  const bottom = y - sy / 2;
  switch (p.kind) {
    case 'counter': {
      const body = lib.surface('wood', p.color, 0.7);
      batch.box(body, x, bottom + (sy - 0.1) / 2, z, sx - 0.12, sy - 0.1, sz - 0.12);
      batch.box(lib.surface('marble', 0xe9e2d6, 0.35), x, top - 0.05, z, sx, 0.1, sz);
      parts.box(0x22262d, x, bottom + 0.1, z, sx - 0.06, 0.16, sz - 0.06);
      const alongX = sx > sz;
      const n = Math.max(1, Math.round(Math.max(sx, sz) / 1.2));
      for (let i = 0; i < n; i++) {
        const o = (i - (n - 1) / 2) * (Math.max(sx, sz) / n);
        if (alongX) parts.box(0xd8b25a, x + o, bottom + sy * 0.52, z, 0.05, sy * 0.62, sz - 0.09);
        else parts.box(0xf0e2bd, x, bottom + sy * 0.52, z + o, sx - 0.09, sy * 0.62, 0.05);
      }
      break;
    }
    case 'shelf': {
      const medical = b.id === 'pharmacy';
      parts.box(p.color, x, y, z, sx - 0.06, sy, 0.08);
      for (const e of [-1, 1]) parts.box(medical ? 0xe3eaf0 : 0x5a6570, x + e * (sx / 2 - 0.02), y, z, 0.04, sy, sz);
      parts.box(0x3a434c, x, bottom + 0.05, z, sx - 0.06, 0.1, sz - 0.1);
      parts.box(p.color, x, top, z, sx - 0.06, 0.05, 0.3);
      const pitch = (sy - 0.14) / 4;
      for (let l = 0; l < 4; l++) {
        const ly = bottom + 0.11 + l * pitch;
        // Upper shelves step back so every level can be read
        const reach = sz / 2 - 0.03 - l * 0.035;
        parts.box(0xc5ccd3, x, ly, z, sx - 0.08, 0.03, reach * 2);
        for (const side of [-1, 1]) fixture(batch, parts, x, ly, z, side > 0 ? 0 : Math.PI, () => {
          stockShelf(lib, batch, parts, medical, l, sx - 0.1, 0.016, reach - 0.1, pitch - 0.03, rnd);
          priceRail(lib, batch, 0, 0, reach + 0.006, sx - 0.08, 0.062, rnd());
        });
      }
      break;
    }
    case 'pillar': {
      const stone = lib.surface('marble', p.color, 0.5);
      const trim = b.id === 'shell_office' ? lib.flat(0x1b232c, 0.3, 0.6) : lib.gold();
      batch.box(stone, x, bottom + 0.22, z, sx, 0.44, sz);
      batch.box(stone, x, top - 0.2, z, sx, 0.4, sz);
      batch.cyl(stone, x, y, z, sx * 0.4, sx * 0.45, sy - 0.8, 18);
      batch.cyl(trim, x, bottom + 0.52, z, sx * 0.48, sx * 0.5, 0.14, 18);
      batch.cyl(trim, x, top - 0.5, z, sx * 0.5, sx * 0.44, 0.16, 18);
      break;
    }
    case 'desk': {
      const executive = b.id === 'shell_office';
      const wood = lib.surface('wood', p.color, 0.65);
      const along = Math.max(sx, sz);
      const deep = Math.min(sx, sz);
      // Local +Z is the sitter's side
      fixture(batch, parts, x, bottom, z, sz > sx ? Math.PI / 2 : 0, () => {
        batch.box(executive ? lib.flat(0x10151b, 0.18, 0.4) : wood, 0, sy - 0.05, 0, along, 0.1, deep);
        for (const s of [-1, 1]) batch.box(wood, s * (along / 2 - 0.4), (sy - 0.1) / 2, 0, 0.7, sy - 0.1, deep - 0.14);
        batch.box(wood, 0, sy * 0.55, -deep / 2 + 0.1, along - 0.2, sy * 0.72, 0.05);
        for (const s of [-1, 1]) for (let i = 0; i < 3; i++) parts.box(0xd1a24a, s * (along / 2 - 0.4), 0.16 + i * 0.25, deep / 2 - 0.05, 0.2, 0.04, 0.05);
        if (executive) {
          batch.box(lib.emissive(0x10b981, 1.6), 0, 0.2, -deep / 2 + 0.06, along - 0.3, 0.05, 0.04, { cast: false });
          return;
        }
      });
      if (!executive) dressDesk(lib, batch, parts, x, top, z);
      break;
    }
    case 'display_pedestal': {
      const pawn = b.id === 'pawn_shop';
      const trim = pawn ? lib.flat(0xf59e0b, 0.35, 0.4) : lib.gold();
      batch.box(pawn ? lib.flat(p.color, 0.5, 0.2) : lib.surface('wood', 0x5b4a44, 0.5), x, bottom + (sy - 0.12) / 2, z, sx - 0.14, sy - 0.12, sz - 0.14);
      batch.box(pawn ? lib.flat(0x3b4048, 0.35, 0.4) : lib.surface('marble', 0xf1e9dc, 0.3), x, top - 0.06, z, sx, 0.12, sz);
      batch.box(trim, x, top - 0.16, z, sx - 0.06, 0.06, sz - 0.06);
      batch.box(trim, x, bottom + 0.12, z, sx - 0.06, 0.08, sz - 0.06);
      break;
    }
    case 'pedestal_art': {
      const stone = lib.surface('marble', p.color, 0.35);
      batch.box(stone, x, bottom + 0.12, z, sx, 0.24, sz);
      batch.box(stone, x, y, z, sx - 0.36, sy - 0.3, sz - 0.36);
      batch.box(stone, x, top - 0.08, z, sx - 0.08, 0.16, sz - 0.08);
      // Brass caption plate toward the entrance
      parts.box(0xd4a028, x, y + 0.1, z + sz / 2 - 0.17, 0.62, 0.2, 0.02);
      parts.box(0x4a3410, x, y + 0.13, z + sz / 2 - 0.158, 0.46, 0.02, 0.01);
      parts.box(0x4a3410, x, y + 0.07, z + sz / 2 - 0.158, 0.34, 0.02, 0.01);
      break;
    }
    case 'vault_frame': {
      const steel = lib.flat(p.color, 0.35, 0.75);
      const door = b.vaultDoor;
      // Jambs cover the wall ends, which reach 0.3 m into the nominal opening like their colliders
      const openW = door ? door.width - 0.64 : sx - 1;
      const openH = door ? door.center.y + door.height / 2 : sy - 0.7;
      const jamb = (sx - openW) / 2;
      for (const s of [-1, 1]) {
        batch.box(steel, x + s * (openW / 2 + jamb / 2), sy / 2, z, jamb, sy, sz);
        for (let i = 0; i < 6; i++) parts.sphere(0xc4cbd4, x + s * (openW / 2 + jamb / 2), 0.5 + i * 0.6, z + sz / 2, 0.075);
      }
      batch.box(steel, x, (openH + sy) / 2, z, sx, sy - openH, sz);
      // Solid wall above the frame: the vault is sealed right up to the ceiling
      batch.box(lib.surface('stucco', b.wallColor, 0.94), x, (sy + b.height) / 2, z, sx, b.height - sy, sz * 0.8);
      const n = 10;
      for (let i = 0; i < n; i++) {
        parts.box(i % 2 ? 0x20242a : 0xf0b429, x - sx / 2 + (sx / n) * (i + 0.5), openH + 0.16, z + sz / 2 + 0.01, sx / n, 0.2, 0.03);
      }
      break;
    }
    case 'juggler_bank':
      buildJugglerIsland(lib, batch, parts, p);
      break;
    case 'bed': {
      // Headboard against the south wall
      fixture(batch, parts, x, bottom, z, Math.PI, () => buildBed(lib, batch, parts, sx, sz));
      break;
    }
    case 'sofa': {
      // Local +Z is the seat front; the living-room sofa faces the coffee table to the west
      fixture(batch, parts, x, bottom, z, -Math.PI / 2, () => buildSofa(lib, batch, parts, sz, sx));
      break;
    }
    case 'table': {
      const folding = b.id === 'laundromat';
      const wood = folding ? lib.flat(0xf2f6f8, 0.4, 0.1) : lib.surface('wood', p.color, 0.6);
      batch.box(wood, x, top - 0.04, z, sx, 0.08, sz);
      for (const s of [-1, 1]) for (const k of [-1, 1]) {
        parts.box(folding ? 0x8fa3b0 : 0x4e3524, x + s * (sx / 2 - 0.1), bottom + (sy - 0.08) / 2, z + k * (sz / 2 - 0.1), 0.08, sy - 0.08, 0.08);
      }
      if (folding) {
        batch.box(wood, x, bottom + 0.22, z, sx - 0.2, 0.04, sz - 0.2);
        for (let i = 0; i < 3; i++) for (let k = 0; k < 4; k++) parts.box([0x5cc4e8, 0xf7f4ec, 0xf2a7b5, 0xf3c96a][(i + k) % 4], x - 1.2 + i * 0.52, bottom + 0.28 + k * 0.07, z, 0.44, 0.06, 0.5, { ry: (rnd() - 0.5) * 0.12 });
        break;
      }
      batch.box(wood, x, bottom + 0.16, z, sx - 0.24, 0.04, sz - 0.24);
      dressCoffeeTable(lib, batch, parts, x, top, z);
      break;
    }
    case 'workbench': {
      // Local +Z faces the car (west)
      fixture(batch, parts, x, bottom, z, -Math.PI / 2, () => {
        const w = sz;
        const d = sx;
        batch.box(lib.surface('wood', 0xb98a5c, 0.8), 0, sy - 0.06, 0, w, 0.12, d);
        for (const s of [-1, 1]) for (const k of [-1, 1]) parts.box(p.color, s * (w / 2 - 0.08), (sy - 0.12) / 2, k * (d / 2 - 0.08), 0.1, sy - 0.12, 0.1);
        parts.box(p.color, 0, 0.24, 0, w - 0.2, 0.05, d - 0.2);
        // Red roller cabinet, vice, engine block, socket tray
        parts.box(0xc4302b, -w / 2 + 0.55, 0.5, 0.08, 0.86, 0.78, d - 0.34);
        for (let i = 0; i < 5; i++) {
          parts.box(0xdd4740, -w / 2 + 0.55, 0.2 + i * 0.15, d / 2 - 0.07, 0.8, 0.125, 0.03);
          parts.box(0xe8ecef, -w / 2 + 0.55, 0.23 + i * 0.15, d / 2 - 0.045, 0.62, 0.02, 0.025);
        }
        parts.box(0x3f6f8f, w / 2 - 0.4, sy + 0.1, d / 2 - 0.24, 0.26, 0.2, 0.2);
        parts.box(0x9aa6b0, w / 2 - 0.4, sy + 0.16, d / 2 - 0.08, 0.3, 0.14, 0.06);
        parts.cyl(0xc9d2d8, w / 2 - 0.4, sy + 0.1, d / 2 + 0.06, 0.018, 0.018, 0.3, 8, { rx: Math.PI / 2 });
        parts.box(0x6e7a84, 0.75, 0.46, 0, 0.7, 0.4, 0.5);
        for (let i = 0; i < 4; i++) parts.cyl(0xb4bec6, 0.52 + i * 0.155, 0.7, 0, 0.055, 0.055, 0.12, 10);
        for (let i = 0; i < 7; i++) parts.cyl(0xd4dadf, -0.35 + i * 0.09, sy + 0.03, 0.42, 0.028, 0.032, 0.06, 10);
        parts.box(0x2b3138, -0.08, sy + 0.01, 0.42, 0.72, 0.02, 0.16);
        // Shadow board with hand tools
        const board = -d / 2 - 0.5;
        parts.box(0x2f6f86, 0, 1.95, board, w, 1.5, 0.05);
        for (let i = 0; i < 9; i++) {
          const ox = -1.55 + i * 0.36;
          const len = 0.3 + ((i * 7) % 5) * 0.08;
          parts.box(0xc6d0d7, ox, 2.2, board + 0.05, 0.05, len, 0.03);
          if (i % 3 === 0) parts.add(new THREE.TorusGeometry(0.06, 0.02, 6, 12, Math.PI * 1.5), 0xc6d0d7, ox, 2.24 + len / 2, board + 0.05);
          else if (i % 3 === 1) parts.box(0xe0762c, ox, 2.16 - len / 2, board + 0.05, 0.07, 0.16, 0.045);
          else parts.box(0x8c979f, ox, 2.2 + len / 2, board + 0.05, 0.2, 0.08, 0.05);
        }
        for (let i = 0; i < 4; i++) parts.cyl([0xe0762c, 0x2f9e78, 0xd9cf43, 0x3b82c4][i], -1.3 + i * 0.32, 1.52, board + 0.12, 0.06, 0.06, 0.2, 10);
        parts.box(0x23292f, 0, 1.38, board + 0.12, w - 0.3, 0.04, 0.22);
      });
      break;
    }
    case 'weapon_rack': {
      // Peg wall; the gear itself lives in GearRack so it can follow what the player owns
      parts.box(p.color, x, y, z - sz / 2 + 0.05, sx, sy, 0.1);
      parts.box(0x8a6238, x, top + 0.04, z - sz / 2 + 0.08, sx + 0.12, 0.08, 0.18);
      parts.box(0x8a6238, x, bottom + 0.04, z, sx + 0.12, 0.12, sz);
      parts.box(0x8a6238, x, bottom - 0.12, z, sx - 0.2, 0.24, sz - 0.12);
      for (const s of [-1, 1]) parts.box(0x8a6238, x + s * (sx / 2 + 0.03), y, z - sz / 2 + 0.08, 0.08, sy, 0.18);
      for (let r = 0; r < 8; r++) for (let k = 0; k < 15; k++) parts.box(0x171b20, x - sx / 2 + 0.2 + k * 0.23, bottom + 0.35 + r * 0.22, z - sz / 2 + 0.102, 0.022, 0.022, 0.006);
      batch.box(lib.emissive(0xffd9a0, 1.8), x, top - 0.04, z - sz / 2 + 0.22, sx - 0.3, 0.03, 0.05, { cast: false });
      break;
    }
    case 'corkboard': {
      const plan = lib.canvas('heist-plan', 768, 384, drawHeistPlan);
      parts.box(0x4c3322, x, y, z, sx + 0.14, sy + 0.14, sz * 0.6);
      batch.add(plan, new THREE.PlaneGeometry(sx, sy), x, y, z + sz / 2, { keepUv: true, cast: false });
      // Push-pins and red string in relief
      const pins: Array<[number, number]> = [[-1.12, 0.36], [-0.36, 0.1], [0.32, 0.34], [1.06, -0.3], [0.2, -0.42]];
      for (let i = 0; i < pins.length; i++) {
        const [ax, ay] = pins[i];
        parts.sphere(0xe63b2e, x + ax, y + ay, z + sz / 2 + 0.03, 0.028, 1, 1, 1, 8);
        if (i === 0) continue;
        const [bx, by] = pins[i - 1];
        parts.box(0xd42f2f, x + (ax + bx) / 2, y + (ay + by) / 2, z + sz / 2 + 0.03, Math.hypot(ax - bx, ay - by), 0.008, 0.008, { rz: Math.atan2(ay - by, ax - bx) });
      }
      break;
    }
    case 'rug': {
      const fy = WALK_Y + 0.02;
      const layer = (color: number, w: number, d: number, i: number): void => {
        batch.ground(lib.overlay(lib.carpet(color), 3 + i), x - w / 2, x + w / 2, z - d / 2, z + d / 2, fy + i * 0.003);
      };
      layer(p.color, sx, sz, 0);
      layer(0xe0b06a, sx - 0.5, sz - 0.5, 1);
      layer(0x9a4a38, sx - 0.72, sz - 0.72, 2);
      for (let i = 0; i < 5; i++) {
        const geo = new THREE.CircleGeometry(0.5, 4);
        geo.rotateX(-Math.PI / 2);
        batch.add(lib.overlay(lib.carpet(i % 2 ? 0xe0b06a : 0x2f7f86), 7), geo, x - sx / 2 + 1.1 + i * ((sx - 2.2) / 4), fy + 0.012, z, { cast: false });
      }
      for (const s of [-1, 1]) for (let i = 0; i < 26; i++) parts.box(0xf0dfbd, x + s * (sx / 2 + 0.06), WALK_Y + 0.02, z - sz / 2 + 0.08 + i * ((sz - 0.16) / 25), 0.12, 0.01, 0.03);
      break;
    }
    case 'washer': {
      // Row of front-loaders facing the entrance; the spinning drums are animated separately
      const n = Math.round(sx / WASHER_PITCH);
      for (let i = 0; i < n; i++) {
        const mx = x + (i - (n - 1) / 2) * WASHER_PITCH;
        const front = z + sz / 2;
        parts.box(0xf4f8fa, mx, bottom + (sy - 0.02) / 2, z, WASHER_PITCH - 0.06, sy - 0.02, sz - 0.02);
        parts.box(0x0f2b36, mx, top - 0.16, front + 0.005, WASHER_PITCH - 0.14, 0.22, 0.03);
        batch.box(lib.emissive(0x35e6ff, 1.5), mx + 0.26, top - 0.15, front + 0.024, 0.3, 0.1, 0.02, { cast: false });
        parts.cyl(0xdfe8ec, mx - 0.36, top - 0.15, front + 0.03, 0.055, 0.055, 0.05, 14, { rx: Math.PI / 2 });
        parts.add(new THREE.TorusGeometry(0.37, 0.055, 10, 30), 0xc9d5db, mx, bottom + 0.56, front + 0.01);
        parts.cyl(0x0b1a22, mx, bottom + 0.56, front - 0.045, 0.35, 0.35, 0.1, 28, { rx: Math.PI / 2 });
        parts.box(0x8fa3b0, mx + 0.42, bottom + 0.56, front + 0.05, 0.06, 0.16, 0.05);
        parts.box(0xb9c7cf, mx, bottom + 0.06, front, WASHER_PITCH - 0.1, 0.1, 0.02);
      }
      break;
    }
    case 'slot_bank':
      buildSlotBank(lib, batch, parts, p);
      break;
    case 'bj_table':
      buildBlackjackTable(lib, batch, parts, p);
      break;
    case 'roulette_table':
      buildRouletteTable(lib, batch, parts, p);
      break;
    case 'poker_table':
    case 'baccarat_table':
      buildCardTable(lib, batch, parts, p);
      break;
    case 'prize_exchange':
      buildPrizeExchange(lib, batch, parts, p);
      break;
    case 'medal_counter':
      buildMedalCounter(lib, batch, parts, p);
      break;
    case 'settlement_machine':
      buildSettlementKiosk(lib, batch, parts, p);
      break;
    case 'bottle_shelf':
      buildBottleShelf(lib, batch, parts, p);
      break;
    case 'bar_booth':
      buildBooth(lib, batch, parts, p, x < (b.bounds.minX + b.bounds.maxX) / 2 ? 0 : Math.PI);
      break;
    case 'neon_stage':
      buildNeonStage(lib, batch, parts, p);
      break;
    case 'bar_counter':
      if (b.id === 'girls_bar') buildVelvetBar(lib, batch, parts, p);
      else buildBar(lib, batch, parts, x, bottom, z, sx, sy, sz, 0, 2.05);
      break;
  }
}

/* ------------------------------------------------------------------ */
/* Golden Palm: facade, gaming floor and fittings                      */
/* ------------------------------------------------------------------ */

/** Three phases of marquee bulbs; `CityVisuals` runs them round. */
function chaseMaterials(lib: MaterialLibrary): THREE.MeshStandardMaterial[] {
  return [0, 1, 2].map((i) =>
    lib.material(`chase:${i}`, () => new THREE.MeshStandardMaterial({ color: 0xffe2a0, emissive: 0xffc04a, emissiveIntensity: 1.5, roughness: 0.4 }))
  );
}

/** Bulbs spaced along a rectangle standing in the local XY plane. */
function bulbFrame(batch: GeometryBatch, mats: THREE.Material[], cx: number, cy: number, z: number, w: number, h: number, pitch: number, r: number): void {
  const nx = Math.round(w / pitch);
  const ny = Math.round(h / pitch);
  const total = 2 * (nx + ny);
  for (let i = 0; i < total; i++) {
    const [x, y] =
      i < nx ? [-w / 2 + (i / nx) * w, h / 2]
      : i < nx + ny ? [w / 2, h / 2 - ((i - nx) / ny) * h]
      : i < 2 * nx + ny ? [w / 2 - ((i - nx - ny) / nx) * w, -h / 2]
      : [-w / 2, -h / 2 + ((i - 2 * nx - ny) / ny) * h];
    batch.add(mats[i % 3], new THREE.SphereGeometry(r, 7, 5), cx + x, cy + y, z, { cast: false });
  }
}

/** Neon palm drawn with tubes: trunk, seven arching fronds, three coconuts. Local XY plane. */
function neonPalm(lib: MaterialLibrary, batch: GeometryBatch, x: number, y: number, z: number, s: number): void {
  const gold = lib.neon(0xffc04a, 3.6, 1.4);
  const green = lib.neon(0x3dff9a, 2.6, 0.9);
  const tube = (mat: THREE.Material, pts: Array<[number, number]>, r: number): void => {
    const curve = new THREE.CatmullRomCurve3(pts.map(([px, py]) => new THREE.Vector3(px * s, py * s, 0)));
    batch.add(mat, new THREE.TubeGeometry(curve, 14, r * s, 6), x, y, z, { cast: false });
  };
  for (const o of [-0.13, 0.13]) tube(gold, [[o * 1.6, 0], [o + 0.12, 1.5], [o + 0.05, 3], [0.1 + o * 0.4, 4.2]], 0.055);
  for (let i = 0; i < 5; i++) tube(gold, [[-0.12, 0.6 + i * 0.75], [0.1, 0.5 + i * 0.75], [0.32, 0.62 + i * 0.75]], 0.035);
  for (const [dx, dy, droop] of [[-2.3, 0.1, -0.9], [-1.9, 1.0, 0.1], [-0.9, 1.7, 1.1], [0.35, 1.9, 1.5], [1.5, 1.5, 0.9], [2.2, 0.8, -0.1], [2.4, -0.1, -1.1]]) {
    for (const k of [0, 0.16]) tube(green, [[0.1, 4.2], [0.1 + dx * 0.5, 4.35 + dy * 0.85 - k], [0.1 + dx, 4.2 + droop - k * 2]], 0.05);
  }
  for (const [cx, cy] of [[-0.15, 4], [0.2, 3.9], [0.4, 4.1]]) batch.add(gold, new THREE.SphereGeometry(0.15 * s, 10, 8), x + cx * s, y + cy * s, z + 0.05, { cast: false });
}

/** Beachfront landmark: stepped art-deco hotel front, gold fins, arched entrance and a running marquee. */
function buildCasinoFacade(lib: MaterialLibrary, batch: GeometryBatch, b: DecorativeBuildingSpec): void {
  const { minX, maxX, minZ, maxZ } = b.bounds;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const w = maxX - minX;
  const d = maxZ - minZ;
  const h = b.height;
  const wall = lib.surface('stucco', 0x4a2238, 0.9);
  const deep = lib.surface('stucco', 0x2f1526, 0.9);
  const gold = lib.gold();
  const marble = lib.surface('marble', 0xf0dfc0, 0.4);
  const chase = chaseMaterials(lib);
  const warm = lib.roomWindow(0xffb85a, 1.6);
  const rose = lib.roomWindow(0xff5a9a, 1.3);
  const wingH = 9.6;
  const core = 27;

  batch.box(wall, cx, h / 2, cz, core, h, d);
  for (const s of [-1, 1]) batch.box(deep, cx + s * (core / 2 + (w - core) / 4), wingH / 2, cz, (w - core) / 2, wingH, d);
  // Crown steps back twice above the parapet
  batch.box(deep, cx, h + 1.1, cz + 1, core * 0.66, 2.2, d * 0.7);
  batch.box(wall, cx, h + 2.8, cz + 1, core * 0.4, 1.4, d * 0.5);
  for (const [y, bw, bd, oz] of [[h, core, d, 0], [h + 2.2, core * 0.66, d * 0.7, 1], [h + 3.5, core * 0.4, d * 0.5, 1]] as const) batch.box(gold, cx, y + 0.1, cz + oz, bw + 0.5, 0.22, bd + 0.5);
  for (const s of [-1, 1]) batch.box(gold, cx + s * (core / 2 + (w - core) / 4), wingH + 0.1, cz, (w - core) / 2 + 0.4, 0.22, d + 0.5);
  batch.box(marble, cx, 0.45, cz, w + 0.2, 0.9, d + 0.2);

  for (const side of ['N', 'S'] as Dir[]) {
    const f = facade(b.bounds, side);
    batch.at(f.x, 0, f.z, DIR_YAW[side], () => {
      // Gold fins and tall ribbon windows between them
      for (let i = 0; i <= 12; i++) {
        const x = (i / 12 - 0.5) * (core - 0.6);
        if (side === 'N' && Math.abs(x) < 7.4) continue;
        batch.box(gold, x, h / 2 + 0.4, 0.22, 0.24, h - 1, 0.5);
      }
      for (let i = 0; i < 12; i++) {
        const x = ((i + 0.5) / 12 - 0.5) * (core - 0.6);
        if (side === 'N' && Math.abs(x) < 7.4) continue;
        for (let fl = 0; fl < 3; fl++) batch.box((i + fl) % 4 === 1 ? rose : warm, x, 2.6 + fl * 2.6, 0.05, 1.15, 1.9, 0.08, { cast: false });
      }
      for (const s of [-1, 1]) for (let i = 0; i < 3; i++) for (let fl = 0; fl < 3; fl++) {
        const x = s * (core / 2 + 1.5 + i * 2.7);
        batch.box((i * 2 + fl) % 5 === 0 ? rose : warm, x, 2.5 + fl * 2.7, 0.05, 1.5, 1.7, 0.08, { cast: false });
        batch.box(gold, x, 1.5 + fl * 2.7, 0.14, 1.9, 0.12, 0.3, { cast: false });
      }
      const pink = lib.neon(0xff2f7a, 3, 1);
      for (const s of [-1, 1]) batch.box(pink, s * (core / 2 + (w - core) / 4), wingH - 0.25, 0.2, (w - core) / 2 - 0.4, 0.09, 0.09, { cast: false });
      const sw = side === 'N' ? 23 : 17;
      const sh = side === 'N' ? 2.9 : 2.1;
      const sy = side === 'N' ? 12.1 : 11.6;
      batch.box(lib.flat(0x1a070d, 0.5, 0.2), 0, sy, 0.55, sw + 1.2, sh + 1.2, 0.4);
      batch.add(lib.sign(b.sign ?? 'CASINO', { ...ENTERABLE_SIGNS.casino_hall, emissive: 1.9, width: sw, height: sh }), new THREE.PlaneGeometry(sw, sh), 0, sy, 0.76, { keepUv: true, cast: false });
      bulbFrame(batch, chase, 0, sy, 0.8, sw + 0.7, sh + 0.7, 0.62, 0.12);
      if (side === 'S') return;

      // Grand arch: lit doors, fan window and three concentric neon ribs
      batch.box(lib.flat(0x1a070d, 0.4, 0.2), 0, 2.6, 0.1, 13.4, 5.2, 0.3);
      for (let i = 0; i < 6; i++) {
        const x = (i - 2.5) * 1.7;
        batch.box(lib.emissive(0xffb45a, 1.15), x, 1.75, 0.28, 1.5, 3.2, 0.05, { cast: false });
        batch.box(gold, x, 1.75, 0.33, 0.09, 3.3, 0.08, { cast: false });
        for (const e of [-1, 1]) batch.box(gold, x + e * 0.78, 1.75, 0.32, 0.1, 3.4, 0.12, { cast: false });
      }
      const fan = new THREE.CircleGeometry(4.3, 28, 0, Math.PI);
      batch.add(lib.emissive(0xff9a3c, 1.0), fan, 0, 4.4, 0.27, { keepUv: true, cast: false });
      for (let i = 1; i < 8; i++) batch.box(gold, Math.cos((i / 8) * Math.PI) * 2.2, 4.4 + Math.sin((i / 8) * Math.PI) * 2.2, 0.32, 4.3, 0.1, 0.08, { rz: (i / 8) * Math.PI, cast: false });
      batch.add(gold, new THREE.TorusGeometry(4.55, 0.26, 10, 40, Math.PI), 0, 4.4, 0.4);
      for (const [r, mat] of [[5.05, lib.neon(0xff2f7a, 3.2, 1.2)], [5.45, lib.neon(0xffb52e, 3.4, 1.3)], [5.85, lib.neon(0xff5a2e, 3, 1.1)]] as const) batch.add(mat, new THREE.TorusGeometry(r, 0.07, 8, 44, Math.PI), 0, 4.4, 0.42, { cast: false });
      // Canopy with a coffered bulb ceiling
      batch.box(gold, 0, 4.25, 1.4, 12.6, 0.34, 2.5);
      batch.box(lib.flat(0x2a0a14, 0.6), 0, 4.07, 1.4, 12.2, 0.04, 2.2, { cast: false });
      for (let i = 0; i < 14; i++) for (let k = 0; k < 3; k++) batch.add(chase[(i + k) % 3], new THREE.SphereGeometry(0.09, 7, 5), -5.6 + i * 0.86, 4.02, 0.7 + k * 0.7, { cast: false });
      for (let i = 0; i < 20; i++) batch.add(chase[i % 3], new THREE.SphereGeometry(0.1, 7, 5), -6.1 + i * 0.642, 4.25, 2.7, { cast: false });
      for (const s of [-1, 1]) {
        batch.cyl(marble, s * 5.7, 2.1, 2.2, 0.32, 0.38, 4.1, 18);
        batch.cyl(gold, s * 5.7, 0.3, 2.2, 0.46, 0.5, 0.5, 18);
        batch.cyl(gold, s * 5.7, 3.95, 2.2, 0.46, 0.36, 0.3, 18);
      }
      batch.ground(lib.overlay(lib.flat(0x8c1222, 1), 3), -2.2, 2.2, 0.3, 2.9, WALK_Y + 0.02);
      const pool = new THREE.PlaneGeometry(34, 15);
      pool.rotateX(-Math.PI / 2);
      batch.add(lib.streetPool(0xff8a3c, 0.4), pool, 0, WALK_Y + 0.04, 4.6, { keepUv: true, cast: false, receive: false });
      neonPalm(lib, batch, 0, h + 3.6, -4.6, 1.5);
      for (const s of [-1, 1]) neonPalm(lib, batch, s * 17.8, wingH + 0.2, -1.4, 0.8);
    });
  }
  for (const side of ['E', 'W'] as Dir[]) {
    const f = facade(b.bounds, side);
    batch.at(f.x, 0, f.z, DIR_YAW[side], () => {
      for (let i = 0; i < 5; i++) for (let fl = 0; fl < 3; fl++) batch.box((i + fl) % 4 === 0 ? rose : warm, -5.6 + i * 2.8, 2.5 + fl * 2.7, 0.05, 1.5, 1.7, 0.08, { cast: false });
      for (let i = 0; i <= 5; i++) batch.box(gold, -7 + i * 2.8, wingH / 2, 0.12, 0.2, wingH - 0.6, 0.3);
    });
  }
}

/** Triangular marquee with running bulbs and tonight's titles. */
function buildCinemaMarquee(lib: MaterialLibrary, batch: GeometryBatch, b: DecorativeBuildingSpec): void {
  const f = facade(b.bounds, 'S');
  const chase = chaseMaterials(lib);
  batch.at(f.x, 0, f.z, 0, () => {
    batch.box(lib.flat(0x8c1226, 0.5, 0.2), 0, 4.1, 1.3, 14, 1.5, 2.6);
    const titles = lib.canvas('cinema-marquee', 1024, 112, (ctx, w, h) => {
      ctx.fillStyle = '#fff4d6';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#7a0f1e';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '900 62px "Arial Black", "Hiragino Sans", sans-serif';
      ctx.fillText('MIDNIGHT HEIST  ★  真夜中の強盗', w / 2, h / 2 + 4);
    }, 0.85);
    batch.add(titles, new THREE.PlaneGeometry(12.6, 1.15), 0, 4.1, 2.62, { keepUv: true, cast: false });
    bulbFrame(batch, chase, 0, 4.1, 2.64, 13.5, 1.36, 0.5, 0.075);
    for (let i = 0; i < 12; i++) for (let k = 0; k < 3; k++) batch.add(chase[(i + k) % 3], new THREE.SphereGeometry(0.07, 6, 5), -6 + i * 1.09, 3.33, 0.6 + k * 0.8, { cast: false });
  });
}

/** One row of cabinets against the north wall; each has a lit belly, reels, a candle and a pull arm. */
function buildSlotBank(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, p: InteriorPropSpec): void {
  const { x, z } = p.pos;
  const { x: len, y: tall, z: depth } = p.size;
  const bottom = p.pos.y - tall / 2;
  const themes: Array<[string, string, string]> = [['#ff2f7a', '7 7 7', 'LUCKY 7'], ['#22c8ff', '★ 7 ★', 'BAY WAVE'], ['#ffae2a', '7 ♣ 7', 'GOLD PALM'], ['#9a5aff', '♦ ♦ 7', 'NIGHT RUN']];
  const screens = themes.map(([tone, reels, title], i) =>
    lib.canvas(`slot-screen:${i}`, 256, 320, (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, tone);
      g.addColorStop(0.4, '#180a1c');
      g.addColorStop(1, tone);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fff6d8';
      ctx.font = '900 38px "Arial Black", sans-serif';
      ctx.fillText(title, w / 2, 58);
      ctx.fillStyle = '#fffaf0';
      for (let r = 0; r < 3; r++) ctx.fillRect(22 + r * 73, 98, 66, 124);
      ctx.fillStyle = '#c9152c';
      ctx.font = '900 58px Georgia, serif';
      reels.split(' ').forEach((c, r) => ctx.fillText(c, 55 + r * 73, 180));
      ctx.fillStyle = '#ffd84a';
      ctx.fillRect(14, 156, w - 28, 5);
      ctx.font = '900 34px "Arial Black", sans-serif';
      ctx.fillText('JACKPOT 50x', w / 2, 284);
    }, 0.6)
  );
  const n = 7;
  const pitch = len / n;
  parts.box(p.color, x, bottom + tall / 2, z - 0.15, len, tall, 0.3);
  for (let i = 0; i < n; i++) {
    // The middle place belongs to the live `SlotRig`
    if (i === 3) continue;
    const theme = i % 4;
    const tone = [0xff2f7a, 0x22c8ff, 0xffae2a, 0x9a5aff][theme];
    // Local +Z is the player's side
    fixture(batch, parts, x + (i - (n - 1) / 2) * pitch, bottom, z, 0, () => {
      const w = pitch - 0.16;
      const front = depth / 2;
      parts.box(0x1c1420, 0, 0.36, front * 0.5, w, 0.72, front);
      parts.box(0xd8a13a, 0, 0.75, front * 0.56, w + 0.03, 0.07, front * 0.96);
      parts.box(0x241a2a, 0, 0.84, front - 0.16, w - 0.08, 0.1, 0.34, { rx: 0.25 });
      parts.box(0x1c1420, 0, tall * 0.68, front * 0.36, w, tall * 0.64, front * 0.6);
      batch.add(screens[theme], new THREE.PlaneGeometry(w - 0.14, 1.06), 0, 1.44, front * 0.665, { keepUv: true, cast: false });
      const neon = lib.neon(tone, 2.8, 2.8);
      for (const s of [-1, 1]) batch.box(neon, s * (w / 2 - 0.02), 1.42, front * 0.665, 0.035, 1.12, 0.04, { cast: false });
      batch.box(neon, 0, tall + 0.02, front * 0.6, w, 0.05, 0.06, { cast: false });
      batch.box(chaseMaterials(lib)[i % 3], 0, 0.36, front + 0.005, w - 0.2, 0.42, 0.02, { cast: false });
      for (let k = 0; k < 4; k++) batch.cyl(lib.emissive([0xff4050, 0xffd84a, 0x3fe08a, 0x36c6ff][k], 1.6), -0.3 + k * 0.2, 0.905, front - 0.14, 0.045, 0.05, 0.03, 10, { rx: 0.25, cast: false });
      batch.cyl(neon, 0, tall + 0.16, front * 0.4, 0.07, 0.09, 0.26, 12, { cast: false });
      // Its neighbour gives up a lever so the hero's arm can swing
      if (i !== 2) {
        parts.cyl(0xc9d2d8, w / 2 + 0.03, 1.1, front * 0.5, 0.018, 0.018, 0.42, 8);
        parts.sphere(0xd32f3a, w / 2 + 0.03, 1.34, front * 0.5, 0.05);
      }
      // Stool
      stool(parts, 0, front + 0.5, 0xa21f2f);
    });
  }
}

function stool(parts: PartBuilder, x: number, z: number, tone: number, h = 0.62): void {
  parts.cyl(0xd8a13a, x, 0.03, z, 0.2, 0.23, 0.05, 16);
  parts.cyl(0xd8a13a, x, h / 2, z, 0.028, 0.028, h, 8);
  parts.cyl(tone, x, h + 0.03, z, 0.2, 0.19, 0.1, 18);
}

const CHIP_TONES = [0xd32f3a, 0x2f6fd0, 0x1f9c62, 0x23202a, 0xf2ead8];
function chipStack(parts: PartBuilder, x: number, y: number, z: number, n: number, tone: number): void {
  for (let i = 0; i < n; i++) parts.cyl(i % 2 ? 0xf6f0e2 : tone, x + Math.sin(i * 3.1 + x) * 0.006, y + 0.011 + i * 0.02, z, 0.055, 0.055, 0.019, 14);
}

function buildBlackjackTable(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, p: InteriorPropSpec): void {
  const { x: w, y: h, z: d } = p.size;
  fixture(batch, parts, p.pos.x, p.pos.y - h / 2, p.pos.z, 0, () => {
    // Half-moon top: dealer on the flat north edge, players round the curve
    const R = w / 2;
    const sz = d / R;
    const half = (r: number, y0: number, t: number): THREE.BufferGeometry => {
      const geo = new THREE.CylinderGeometry(r, r, t, 48, 1, false, -Math.PI / 2, Math.PI);
      geo.scale(1, 1, sz);
      geo.translate(0, y0, 0);
      return geo;
    };
    batch.add(lib.surface('wood', 0x5a2f1c, 0.45), half(R, h - 0.05, 0.1), 0, 0, -d / 2);
    batch.box(lib.surface('wood', 0x5a2f1c, 0.45), 0, h - 0.05, -d / 2, w, 0.1, 0.16);
    const top = new THREE.CircleGeometry(R - 0.16, 48, Math.PI, Math.PI);
    const uv = top.getAttribute('uv');
    // The half disc only covers the lower half of its UV square
    for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * 2);
    top.scale(1, sz, 1);
    top.rotateX(-Math.PI / 2);
    batch.add(lib.blackjackFelt(), top, 0, h + 0.004, -d / 2 + 0.06, { keepUv: true, cast: false });
    const rail = new THREE.TorusGeometry(R - 0.07, 0.085, 10, 48, Math.PI);
    rail.rotateX(Math.PI / 2);
    rail.scale(1, 1, sz);
    parts.add(rail, 0x3a1016, 0, h + 0.02, -d / 2);
    for (const s of [-1, 0, 1]) parts.cyl(0x4a2415, s * 1.3, (h - 0.1) / 2, -0.25, 0.16, 0.3, h - 0.1, 14);
    parts.box(0xd8a13a, 0, 0.05, -0.25, 3.4, 0.08, 0.6);
    // Brass shoe on the dealer's right (west), its mouth towards the middle of the table
    batch.at(SHOE.x - 0.16, h, -0.86, -0.5, () => {
      const brass = lib.gold();
      batch.box(lib.flat(0x1a0d10, 0.35, 0.2), 0, 0.1, -0.02, 0.27, 0.17, 0.42, { rx: 0.12 });
      for (const s of [-1, 1]) batch.box(brass, s * 0.145, 0.11, -0.02, 0.022, 0.22, 0.46, { rx: 0.12 });
      batch.box(brass, 0, 0.215, -0.08, 0.3, 0.02, 0.34, { rx: 0.12 });
      batch.box(brass, 0, 0.03, 0.22, 0.31, 0.05, 0.05);
      batch.box(lib.flat(0xfffaf0, 0.6), 0, 0.085, 0.2, 0.25, 0.1, 0.012, { rx: -0.6 });
    });
    // Chip tray in front of the dealer
    parts.box(0x2a2430, 0.6, h + 0.02, -d / 2 + 0.2, 1.1, 0.05, 0.24);
    for (let i = 0; i < 7; i++) for (let k = 0; k < 5; k++) parts.cyl(CHIP_TONES[i % 5], 0.18 + i * 0.14, h + 0.07, -d / 2 + 0.13 + k * 0.034, 0.05, 0.05, 0.028, 12, { rx: Math.PI / 2 });
    // Two sloping rails hold the hands up to the camera
    for (const { x, z } of [HANDS.player, HANDS.dealer]) {
      const len = CARD_GAP * 4 + CARD.w + 0.1;
      const cx = x - CARD.w / 2 - 0.05 + len / 2;
      batch.box(lib.flat(0x34101a, 0.55, 0.05), cx, h + 0.018 + (CARD.h / 2) * Math.sin(CARD_TILT), z, len, 0.018, CARD.h + 0.03, { rx: CARD_TILT });
      const lip = z + (CARD.h / 2 + 0.02) * Math.cos(CARD_TILT);
      batch.box(lib.gold(), cx, h + 0.022, lip, len, 0.04, 0.016);
    }
    // Neighbouring places; the middle one is where the player stands
    for (const i of [0, 1, 3, 4]) {
      const a = Math.PI * (0.16 + 0.17 * i);
      stool(parts, Math.cos(a) * (R + 0.45), -d / 2 + Math.sin(a) * (d + 0.5), 0x8c1626, 0.66);
    }
  });
}

function buildRouletteTable(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, p: InteriorPropSpec): void {
  const { x: w, y: h, z: d } = p.size;
  fixture(batch, parts, p.pos.x, p.pos.y - h / 2, p.pos.z, 0, () => {
    const wood = lib.surface('wood', 0x5a2f1c, 0.45);
    batch.box(wood, 0, h - 0.06, 0, w, 0.12, d);
    parts.box(0x2a1410, 0, h * 0.42, 0, w - 0.5, h * 0.76, d - 0.6);
    for (const s of [-1, 1]) for (const k of [-1, 1]) {
      parts.cyl(0x4a2415, s * (w / 2 - 0.2), (h - 0.1) / 2, k * (d / 2 - 0.2), 0.1, 0.15, h - 0.1, 12);
      parts.cyl(0xd8a13a, s * (w / 2 - 0.2), 0.08, k * (d / 2 - 0.2), 0.17, 0.18, 0.14, 12);
    }
    // Printed layout south of the wheel, readable from the west
    const top = new THREE.PlaneGeometry(ROULETTE_FELT.w, ROULETTE_FELT.d);
    top.rotateX(-Math.PI / 2);
    batch.add(lib.rouletteFelt(), top, FELT.x - p.pos.x, h + 0.009, FELT.z - p.pos.z, { ry: -Math.PI / 2, keepUv: true, cast: false });
    batch.box(lib.flat(0x0f6b43, 0.95), 0, h + 0.001, 0, w - 0.3, 0.006, d - 0.3, { cast: false });
    for (const s of [-1, 1]) {
      parts.box(0x3a1016, s * (w / 2 - 0.05), h + 0.03, 0, 0.16, 0.13, d);
      parts.box(0x3a1016, 0, h + 0.03, s * (d / 2 - 0.05), w, 0.13, 0.16);
    }
    // Skirt under the tilted bowl of `RouletteRig`
    batch.cyl(lib.flat(0x3a170b, 0.4, 0.1), WHEEL.x - p.pos.x, h + 0.02, WHEEL.z - p.pos.z, 1.0, 1.08, 0.06, 48);
    // The house bank along the dealer's rail
    for (let i = 0; i < 6; i++) chipStack(parts, 1.22, h + 0.008, -0.55 + i * 0.16, 5 + ((i * 3) % 4), CHIP_TONES[i % 5]);
    stool(parts, -w / 2 - 0.45, 2.5, 0x8c1626, 0.66);
  });
}

/* ------------------------------------------------------------------ */
/* Golden Palm hero machines: live rigs driven by `snapshot.casino`    */
/* ------------------------------------------------------------------ */

const TAU = Math.PI * 2;
const smooth = (a: number, b: number, v: number): number => {
  const k = clamp01((v - a) / (b - a));
  return k * k * (3 - 2 * k);
};

/** Slot cabinet frame: +Z looks at the player (world south), +X is world east. */
const SLOT = { x: -11, z: -17.5, yaw: 0 } as const;
const DRUM = { r: 0.36, w: 0.3, pitch: 0.325, y: 1.42, z: 0.42 } as const;
/** Lever on the cabinet's west flank, the side the camera looks past the player's shoulder at. */
const LEVER = { x: -0.7, y: 1.02, z: 0.84, len: 0.58, rest: -0.05, swing: 1.3 } as const;
const BJ = { x: 0, y: 1, z: -11 } as const;
/** Mouth of the card shoe, on the dealer's right hand side (world west). */
const SHOE = { x: -1.1, y: 1.17, z: -11.7 } as const;
const CARD = { w: 0.3, h: 0.425, t: 0.006 } as const;
const CARD_TILT = 0.42;
/** Where each hand's first card lies, table space. */
const HANDS = { player: { x: -0.42, z: 0.28 }, dealer: { x: -0.42, z: -0.7 } } as const;
const CARD_GAP = 0.25;
const MAX_HAND = 12;
/** Hub of the roulette wheel. The whole bowl leans a little towards the player. */
const WHEEL = { x: 19.35, y: 1.3, z: -9.55, tilt: 0.28 } as const;
/** World radius of the ball track, i.e. `rouletteBallRadius === 1`. */
const BALL_TRACK = 0.965;
const BALL_R = 0.036;
const FELT = { x: 19.35, y: 1.012, z: -6.55 } as const;

/** What the HUD is about to stake while nothing is spinning; the chips on the felt follow it. */
export const rouletteStake: { zone: RouletteBetType; bet: number } = { zone: 'red', bet: 100 };

/** Pachislot frame: +Z looks at the player (world +X), -X is the player's left (world +Z). */
const JUGGLER_YAW = Math.PI / 2;
/** Reel cells are printed 2.56 : 1, so width, radius and the three-row window follow from one another. */
const JUGGLER_DRUM = { r: 0.303, w: 0.232, pitch: 0.242, y: 1.351, z: 0.4, window: 0.132 } as const;
const JUGGLER_LEVER = { x: -0.285, y: 0.975, z: 0.935, len: 0.125, rest: -0.16, swing: 0.95 } as const;
const JUGGLER_STOP = { pitch: 0.135, y: 0.975, z: 0.942, travel: 0.016 } as const;
const JUGGLER_EJECT = { x: -0.43, y: 0.975, z: 0.944 } as const;
const JUGGLER_LAMP = { x: -0.42, y: 1.1465, size: 0.126, z: 0.75 } as const;
/** Medal slot on the ledge, right of the glass. */
const JUGGLER_INLET = { x: 0.37, y: 1.1, z: 0.845 } as const;
/** Lower tray (shitazara): floor of the basin, its rim 7 cm higher and proud of the deck so the player can look down into it. */
const JUGGLER_TRAY = { x: 0.06, y: 0.392, z: 0.848, w: 0.78, d: 0.118, h: 0.082, rim: 0.462, front: 0.94 } as const;
/** `z` is the front foot; the box leans towards the player on a wedge. */
const DOLUBAKO = { y: 1.797, z: 0.765, w: 0.62, h: 0.07, d: 0.3, lean: 0.14, crest: 0.066 } as const;
const DATA_LAMP = { y: 2.075, z: 0.7, w: 0.9, h: 0.29 } as const;
/** Player's stool, well left of centre: the view past the right shoulder keeps the glass, the bet lamps and the GOGO lamp. */
export const JUGGLER_SEAT = { x: -0.38, z: 1.46, h: 0.47 } as const;

const fromJuggler = (at: Vec3, x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 => out.set(at.x + z, y, at.z - x);

/** World position of the start lever's ball on the machine at `at`, for a pull of 0..1. */
export function jugglerLeverKnob(at: Vec3, pull: number, out: THREE.Vector3): THREE.Vector3 {
  const a = JUGGLER_LEVER.rest + pull * JUGGLER_LEVER.swing;
  return fromJuggler(at, JUGGLER_LEVER.x, JUGGLER_LEVER.y - Math.sin(a) * JUGGLER_LEVER.len, JUGGLER_LEVER.z + Math.cos(a) * JUGGLER_LEVER.len, out);
}

/** World position of stop button `i` (0 left, 1 centre, 2 right); `press` is its depth 0..1. */
export function jugglerStopButton(at: Vec3, i: number, press: number, out: THREE.Vector3): THREE.Vector3 {
  return fromJuggler(at, (i - 1) * JUGGLER_STOP.pitch, JUGGLER_STOP.y, JUGGLER_STOP.z + 0.03 - press * JUGGLER_STOP.travel, out);
}

/** Where a medal goes in, and the red credit-eject button. */
export const jugglerInlet = (at: Vec3, out: THREE.Vector3): THREE.Vector3 => fromJuggler(at, JUGGLER_INLET.x, JUGGLER_INLET.y + 0.03, JUGGLER_INLET.z, out);
export const jugglerEjectButton = (at: Vec3, out: THREE.Vector3): THREE.Vector3 => fromJuggler(at, JUGGLER_EJECT.x, JUGGLER_EJECT.y, JUGGLER_EJECT.z + 0.03, out);

/** World position of the lever's knob, for the hand that pulls it. */
export function slotLeverKnob(pull: number, out: THREE.Vector3): THREE.Vector3 {
  const a = LEVER.rest + pull * LEVER.swing;
  return out.set(SLOT.x + LEVER.x, LEVER.y + Math.cos(a) * LEVER.len, SLOT.z + LEVER.z + Math.sin(a) * LEVER.len);
}

export function rouletteChipSpot(zone: RouletteBetType, out: THREE.Vector3): THREE.Vector3 {
  const z = ROULETTE_ZONES[zone];
  // Beside the print, so the label stays readable
  const u = (z.u0 + z.u1) / 2 + (zone === 'green' ? 0 : (z.u1 - z.u0) * 0.3);
  const v = zone === 'green' ? 0.45 : z.v0 + (z.v1 - z.v0) * 0.26;
  return out.set(FELT.x + v - ROULETTE_FELT.d / 2, FELT.y, FELT.z + u - ROULETTE_FELT.w / 2);
}

/** Spots other layers aim at: hands, coins and sparkle. */
export const CASINO_SPOTS = {
  coinChute: { x: SLOT.x, y: 0.74, z: SLOT.z + 0.93 },
  coinTray: 0.56,
  shoe: SHOE,
  bjBet: { x: BJ.x + BJ_FELT.bet.x, y: BJ.y + 0.12, z: BJ.z + BJ_FELT.bet.z },
  bjCards: { x: BJ.x + 0.1, y: BJ.y + 0.25, z: BJ.z + 0.1 },
  bjHole: { x: BJ.x + HANDS.dealer.x + CARD_GAP, y: BJ.y + 0.2, z: BJ.z + HANDS.dealer.z },
  wheel: WHEEL
} as const;

/** Denominations match the chips in the HUD tray. */
const DENOMS: Array<{ from: number; tone: number; count: number }> = [
  { from: 0, tone: 0x2c5fa8, count: 4 },
  { from: 500, tone: 0xb3243a, count: 5 },
  { from: 2000, tone: 0x1d8a56, count: 7 },
  { from: 10000, tone: 0x7440b0, count: 9 },
  { from: 50000, tone: 0x1b1c22, count: 12 }
];
const CHIP_H = 0.026;

/** A stack of clay chips that grows with the stake and drops onto its spot. */
class ChipPile {
  readonly group = new THREE.Group();
  private readonly stacks: THREE.Mesh[];
  private readonly target = new THREE.Vector3();
  private amount = 0;
  private drop = 0;

  constructor(lib: MaterialLibrary) {
    this.stacks = DENOMS.map(({ tone, count }) => {
      const pb = new PartBuilder();
      for (let i = 0; i < count; i++) {
        const ox = Math.sin(i * 2.7) * 0.006;
        const oz = Math.cos(i * 4.1) * 0.006;
        const y = (i + 0.5) * CHIP_H;
        pb.cyl(tone, ox, y, oz, 0.095, 0.095, CHIP_H - 0.003, 28);
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * TAU + i * 0.5;
          pb.box(0xfff8e8, ox + Math.cos(a) * 0.084, y, oz + Math.sin(a) * 0.084, 0.026, CHIP_H - 0.001, 0.034, { ry: -a });
        }
      }
      const top = count * CHIP_H;
      pb.cyl(0xfff8e8, 0, top - 0.001, 0, 0.064, 0.064, 0.004, 24);
      pb.cyl(tone, 0, top, 0, 0.054, 0.054, 0.005, 24);
      pb.cyl(0xf0c04a, 0, top + 0.001, 0, 0.03, 0.03, 0.005, 6);
      const m = pb.mesh(lib.painted(0.42, 0.02));
      this.group.add(m);
      return m;
    });
    this.group.visible = false;
  }

  /** Moves the pile towards `to`; a fresh stake falls in from just above. */
  update(amount: number, to: THREE.Vector3, dt: number): void {
    if (amount !== this.amount) {
      if (this.amount === 0) this.group.position.copy(to);
      this.amount = amount;
      this.drop = 0.22;
      const pick = DENOMS.reduce((best, d, i) => (amount >= d.from ? i : best), 0);
      this.stacks.forEach((s, i) => (s.visible = i === pick));
    }
    this.group.visible = amount > 0;
    if (amount <= 0) return;
    this.drop = Math.max(0, this.drop - dt * 1.1);
    const p = this.target.copy(this.group.position);
    const x = damp(p.x, to.x, 13, dt);
    const z = damp(p.z, to.z, 13, dt);
    // Hop over the rails between two zones
    const hop = Math.min(0.12, Math.hypot(to.x - x, to.z - z) * 0.4);
    this.group.position.set(x, to.y + hop + this.drop, z);
  }
}

/**
 * Open drum around local X. A surface point at drum angle `f` faces the player (+Z) exactly when
 * rotation.x === f, because rotating by t moves it to angle f - t. Stop k is centred on f = k * 2PI/stops
 * and samples v = (f + half a stop) / 2PI, which is the k-th cell of the strip from the bottom. Hence at
 * rotation k the middle row shows k, the row above it k + 1 and the row below k - 1.
 */
function drumGeometry(stops: number = SLOT_DRUM_STOPS, radius: number = DRUM.r, width: number = DRUM.w, detail = 8): THREE.BufferGeometry {
  const seg = stops * detail;
  const half = Math.PI / stops;
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= seg; i++) {
    const f = (i / seg) * TAU - half;
    for (const s of [-1, 1]) {
      pos.push((s * width) / 2, Math.sin(f) * radius, Math.cos(f) * radius);
      nor.push(0, Math.sin(f), Math.cos(f));
      uv.push((s + 1) / 2, i / seg);
    }
    if (i < seg) {
      const a = i * 2;
      idx.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

/** Rounded playing card lying flat: group 0 is the face (+Y, top edge at -Z), group 1 the back and edges. */
function cardGeometry(): THREE.BufferGeometry {
  const { w, h, t } = CARD;
  const r = 0.02;
  const s = new THREE.Shape();
  s.moveTo(-w / 2 + r, -h / 2);
  s.lineTo(w / 2 - r, -h / 2);
  s.absarc(w / 2 - r, -h / 2 + r, r, -Math.PI / 2, 0, false);
  s.lineTo(w / 2, h / 2 - r);
  s.absarc(w / 2 - r, h / 2 - r, r, 0, Math.PI / 2, false);
  s.lineTo(-w / 2 + r, h / 2);
  s.absarc(-w / 2 + r, h / 2 - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(-w / 2, -h / 2 + r);
  s.absarc(-w / 2 + r, -h / 2 + r, r, Math.PI, Math.PI * 1.5, false);
  const src = new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false, curveSegments: 5 });
  src.translate(0, 0, -t / 2);
  const p = src.getAttribute('position');
  const n = src.getAttribute('normal');
  const faces: number[] = [];
  const rest: number[] = [];
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i += 3) {
    const nz = n.getZ(i);
    (nz > 0.5 ? faces : rest).push(i, i + 1, i + 2);
    for (let k = i; k < i + 3; k++) {
      const u = p.getX(k) / w + 0.5;
      // The back is read after the card has turned over sideways, so it runs the other way
      uv[k * 2] = nz > 0.5 ? u : nz < -0.5 ? 1 - u : 0.01;
      uv[k * 2 + 1] = Math.abs(nz) > 0.5 ? p.getY(k) / h + 0.5 : 0.01;
    }
  }
  src.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  src.setIndex([...faces, ...rest]);
  src.clearGroups();
  src.addGroup(0, faces.length, 0);
  src.addGroup(faces.length, rest.length, 1);
  src.rotateX(-Math.PI / 2);
  return src;
}

/** Marquee outline: straight shoulders under a shallow arch. */
function crownShape(w: number, shoulder: number, rise: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(w / 2, 0);
  s.lineTo(w / 2, shoulder);
  s.quadraticCurveTo(0, shoulder + rise * 2, -w / 2, shoulder);
  s.lineTo(-w / 2, 0);
  return s;
}

/** Slot cabinet with three real drums and a pull arm. */
class SlotRig {
  readonly group = new THREE.Group();
  private readonly drums: THREE.Mesh[] = [];
  private readonly lever = new THREE.Group();
  private readonly bulbs: THREE.MeshStandardMaterial[];
  private readonly payline: THREE.MeshStandardMaterial;
  private readonly marquee: THREE.MeshStandardMaterial;

  constructor(lib: MaterialLibrary) {
    this.group.position.set(SLOT.x, 0, SLOT.z);
    this.group.rotation.y = SLOT.yaw;
    const wine = 0x7a0f26;
    const dark = 0x2a0610;
    const steel = 0xe9eef2;
    const body = new PartBuilder();
    const chrome = new PartBuilder();
    const batch = new GeometryBatch();
    const lo = DRUM.y - 0.28;
    const hi = DRUM.y + 0.28;

    // Carcass: everything but the reel window
    body.box(dark, 0, 0.06, 0.42, 1.16, 0.12, 0.8);
    body.box(wine, 0, 0.48, 0.42, 1.2, 0.74, 0.84);
    body.box(dark, 0, 1.42, 0.02, 1.2, 1.2, 0.04);
    for (const s of [-1, 1]) body.box(wine, s * 0.55, 1.44, 0.41, 0.1, 1.18, 0.82);
    body.box(wine, 0, (0.84 + lo) / 2, 0.4, 1.02, lo - 0.84, 0.8);
    body.box(wine, 0, (hi + 2.03) / 2, 0.4, 1.02, 2.03 - hi, 0.8);
    body.box(0xf4e3bd, 0, 0.44, 0.843, 0.9, 0.24, 0.01);
    body.box(wine, 0, 0.44, 0.85, 0.84, 0.18, 0.01);
    this.group.add(body.mesh(lib.painted(0.26, 0.35)));

    // Bright trim, window bezel, tray
    for (const y of [0.13, 0.86, 2.03]) chrome.box(steel, 0, y, 0.425, 1.24, 0.035, 0.87);
    for (const s of [-1, 1]) {
      chrome.cyl(steel, s * 0.6, 1.44, 0.82, 0.024, 0.024, 1.16, 12);
      chrome.box(steel, s * 0.505, DRUM.y, 0.815, 0.03, 0.62, 0.05);
      chrome.box(steel, 0, DRUM.y + s * 0.295, 0.815, 1.04, 0.03, 0.05);
      chrome.box(steel, s * 0.1625, DRUM.y, 0.79, 0.016, 0.56, 0.02);
      chrome.box(steel, s * 0.42, 0.585, 0.94, 0.03, 0.12, 0.2);
    }
    chrome.box(steel, 0, 0.53, 0.94, 0.86, 0.025, 0.2);
    chrome.box(steel, 0, 0.58, 1.035, 0.86, 0.11, 0.025);
    chrome.box(steel, 0, 0.75, 0.85, 0.44, 0.17, 0.03);
    // Lever hub
    chrome.cyl(steel, LEVER.x + 0.045, LEVER.y, LEVER.z, 0.085, 0.085, 0.11, 20, { rz: Math.PI / 2 });
    chrome.box(steel, LEVER.x + 0.08, LEVER.y, LEVER.z - 0.1, 0.05, 0.2, 0.24);
    this.group.add(chrome.mesh(lib.chrome()));
    batch.box(lib.flat(0x0a0406, 0.8), 0, 0.745, 0.866, 0.36, 0.11, 0.01, { cast: false });
    [0xffd23c, 0x37d67a, 0xff3b5c].forEach((c, i) => batch.cyl(lib.emissive(c, 1.4), -0.24 + i * 0.24, 0.99, 0.806, 0.055, 0.06, 0.03, 20, { rx: Math.PI / 2, cast: false }));

    // Lamps behind the glass wash the drums from above and below
    for (const s of [-1, 1]) batch.box(lib.emissive(0xfff0cc, 1.5), 0, DRUM.y + s * 0.27, 0.765, 0.98, 0.014, 0.02, { cast: false });
    const drum = drumGeometry();
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(drum, lib.slotReel());
      m.position.set((i - 1) * DRUM.pitch, DRUM.y, DRUM.z);
      m.receiveShadow = true;
      this.drums.push(m);
      this.group.add(m);
    }
    this.payline = lib.material('slot-payline', () => new THREE.MeshStandardMaterial({ color: 0xff1a30, emissive: 0xff1a30, emissiveIntensity: 1.8, roughness: 0.4 }));
    batch.box(this.payline, 0, DRUM.y, 0.8, 0.99, 0.012, 0.006, { cast: false });
    for (const s of [-1, 1]) batch.add(this.payline, new THREE.ConeGeometry(0.035, 0.06, 3), s * 0.475, DRUM.y, 0.815, { rz: (s * Math.PI) / 2, cast: false });
    const glass = lib.material('slot-glass', () => new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.07, roughness: 0.03, metalness: 0.2, depthWrite: false }));
    batch.add(glass, new THREE.PlaneGeometry(0.98, 0.56), 0, DRUM.y, 0.822, { keepUv: true, cast: false, receive: false });

    // Marquee crown
    this.marquee = lib.slotMarquee();
    const crown = crownShape(1.24, 0.34, 0.24);
    const back = new THREE.ExtrudeGeometry(crown, { depth: 0.3, bevelEnabled: false, curveSegments: 20 });
    batch.add(lib.gold(), back, 0, 2.05, 0.46);
    const face = new THREE.ShapeGeometry(crownShape(1.14, 0.31, 0.22), 20);
    const fp = face.getAttribute('position');
    const fuv = face.getAttribute('uv');
    for (let i = 0; i < fuv.count; i++) fuv.setXY(i, fp.getX(i) / 1.14 + 0.5, fp.getY(i) / 0.53);
    batch.add(this.marquee, face, 0, 2.07, 0.772, { keepUv: true, cast: false });

    this.bulbs = [0, 1, 2].map((i) =>
      lib.material(`slot-bulb:${i}`, () => new THREE.MeshStandardMaterial({ color: 0xffe2a0, emissive: 0xffc04a, emissiveIntensity: 1.5, roughness: 0.35 }))
    );
    crown.getSpacedPoints(42).slice(0, 42).forEach((p, i) => batch.add(this.bulbs[i % 3], new THREE.SphereGeometry(0.024, 10, 7), p.x * 0.96, 2.065 + p.y * 0.96, 0.782, { cast: false }));
    for (const s of [-1, 1]) for (let i = 0; i < 9; i++) batch.add(this.bulbs[(i + (s > 0 ? 1 : 0)) % 3], new THREE.SphereGeometry(0.018, 10, 7), s * 0.552, 1.12 + i * 0.076, 0.826, { cast: false });
    batch.build(this.group);

    // Pull arm; positive rotation.x brings the knob down towards the player
    const arm = new PartBuilder();
    arm.cyl(steel, 0, LEVER.len / 2, 0, 0.017, 0.024, LEVER.len, 14);
    arm.sphere(steel, 0, 0, 0, 0.05);
    this.lever.add(arm.mesh(lib.chrome()));
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.068, 24, 18), lib.material('slot-knob', () => new THREE.MeshPhysicalMaterial({ color: 0xd0102c, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.08, emissive: 0x5a0410, emissiveIntensity: 0.6 })));
    knob.position.y = LEVER.len;
    knob.castShadow = true;
    this.lever.add(knob);
    this.lever.position.set(LEVER.x, LEVER.y, LEVER.z);
    this.group.add(this.lever);
  }

  update(c: CasinoState, t: number): void {
    this.drums.forEach((d, i) => (d.rotation.x = c.slotsReelAngles[i] % TAU));
    this.lever.rotation.x = LEVER.rest + c.slotsLeverPull * LEVER.swing;
    const win = clamp01(c.slotsWinGlow);
    this.bulbs.forEach((m, i) => {
      if (win > 0) {
        const on = (Math.floor(t * 14) + i) % 3 === 0;
        m.emissive.setHex((Math.floor(t * 7) + i) % 2 ? 0xff2f9a : 0xffc42a);
        m.emissiveIntensity = on ? 5.5 : 1;
      } else {
        m.emissive.setHex(0xffc04a);
        m.emissiveIntensity = 0.7 + 1.5 * Math.max(0, Math.cos(t * 2.2 - (i * TAU) / 3)) ** 2;
      }
    });
    this.marquee.emissiveIntensity = 0.5 + win * (0.5 + 0.4 * Math.sin(t * 22));
    this.payline.emissiveIntensity = win > 0 ? 2.4 + 1.8 * Math.sin(t * 20) : 1.8;
  }
}

/** Silhouette in (depth, height) extruded across the cabinet and centred on local X = `x`. */
function sideProfile(points: ReadonlyArray<readonly [number, number]>, x: number, width: number, bevel = 0.006): THREE.BufferGeometry {
  const s = new THREE.Shape();
  points.forEach(([z, y], i) => (i ? s.lineTo(z, y) : s.moveTo(z, y)));
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: width - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 1 });
  // Shape X becomes depth (+Z); the extrusion runs towards -X
  geo.rotateY(-Math.PI / 2);
  geo.translate(x + width / 2 - bevel, 0, 0);
  return geo;
}

/** Flat-printed caption strip on the cabinet face. */
function cabinetLabel(lib: MaterialLibrary, batch: GeometryBatch, text: string, x: number, y: number, z: number, w: number, h: number, tone: string, rx = 0): void {
  const mat = lib.canvas(`cabinet-label:${text}:${tone}`, Math.round((w / h) * 64), 64, (ctx, cw, ch) => {
    ctx.fillStyle = '#0b0608';
    ctx.fillRect(0, 0, cw, ch);
    ctx.fillStyle = tone;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 46px "Arial Black", "Hiragino Sans", sans-serif';
    text.split('|').forEach((t, i, all) => ctx.fillText(t, (cw * (i + 0.5)) / all.length, ch / 2 + 3, (cw / all.length) * 0.94));
  }, 0.7);
  batch.add(mat, new THREE.PlaneGeometry(w, h), x, y, z, { rx, keepUv: true, cast: false });
}

/** One shared gold for every medal in the parlour; `shimmerMedals` keeps it alive. */
const MEDAL = { mat: null as THREE.MeshStandardMaterial | null, glint: null as THREE.PointsMaterial | null, ring: null as THREE.MeshBasicMaterial | null };

function medalMaterials(lib: MaterialLibrary): { mat: THREE.MeshStandardMaterial; glint: THREE.PointsMaterial; ring: THREE.MeshBasicMaterial } {
  const mat = lib.material('juggler-medals', () => {
    const m = lib.plate(0xffc640, 0.42).clone();
    m.color.setHex(0xffbe34);
    m.emissive.setHex(0x8a5000);
    m.emissiveIntensity = 0.3;
    m.vertexColors = true;
    return m;
  });
  const glint = lib.material('juggler-glint', () => new THREE.PointsMaterial({ color: 0xfff0b8, map: lib.softGlow(), size: 0.07, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
  const ring = lib.material('juggler-box-ring', () => new THREE.MeshBasicMaterial({ color: 0xffd45a, transparent: true, opacity: 0.6, depthWrite: false, toneMapped: false }));
  return Object.assign(MEDAL, { mat, glint, ring });
}

export function shimmerMedals(t: number): void {
  if (MEDAL.mat) MEDAL.mat.emissiveIntensity = 0.32 + 0.12 * Math.sin(t * 2.6);
  if (MEDAL.glint) {
    const beat = Math.max(0, Math.sin(t * 3.1));
    MEDAL.glint.opacity = 0.25 + 0.75 * beat * beat;
    MEDAL.glint.size = 0.045 + 0.04 * beat;
  }
  if (MEDAL.ring) MEDAL.ring.opacity = 0.42 + 0.24 * Math.sin(t * 2.4);
}

/** Loose medals filling a rectangle to its corners, unit height; scale Y for how full the vessel is. */
function medalHeap(w: number, d: number, h: number, n: number): { heap: THREE.BufferGeometry; glints: THREE.BufferGeometry } {
  const pb = new PartBuilder();
  const rnd = createRng(n);
  const points: number[] = [];
  const crest = (x: number, z: number): number => {
    const u = Math.min(1, Math.abs((2 * x) / w));
    const v = Math.min(1, Math.abs((2 * z) / d));
    return h * ((1 - u ** 2.8) * (1 - v ** 2.8)) ** 0.75;
  };
  // Shaded bed: whatever shows between the loose ones is more medals, deeper down
  const bed = new THREE.PlaneGeometry(w, d, 24, 12).rotateX(-Math.PI / 2);
  const at = bed.getAttribute('position');
  for (let i = 0; i < at.count; i++) at.setY(i, crest(at.getX(i), at.getZ(i)) * 0.9 - 0.004);
  bed.computeVertexNormals();
  pb.add(bed, 0x4a3414);
  const cols = Math.max(2, Math.round(Math.sqrt((n * w) / d)));
  const rows = Math.max(2, Math.ceil(n / cols));
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = ((c + 0.5 + (rnd() - 0.5) * 0.9 + (r % 2 ? 0.25 : -0.25)) / cols - 0.5) * (w - 0.026);
    const z = ((r + 0.5 + (rnd() - 0.5) * 0.9) / rows - 0.5) * (d - 0.026);
    const y = crest(x, z) + rnd() * 0.006;
    const tone = 0.74 + rnd() * 0.26;
    const lean = 0.9 * (1 - 0.4 * rnd());
    pb.cyl(new THREE.Color(tone, tone * (0.94 + rnd() * 0.06), tone * 0.92).getHex(), x, y, z, 0.0165, 0.0165, 0.0036, 12, {
      rx: (rnd() - 0.5) * lean + (z / d) * 0.9, rz: (rnd() - 0.5) * lean - (x / w) * 0.5
    });
    if ((r * cols + c) % 19 === 4) points.push(x, y + 0.012, z);
  }
  // The flanks are steep: medals lie against them all the way down
  for (let i = 0; i < n * 0.7; i++) {
    const long = rnd() < w / (w + d);
    const side = rnd() < 0.5 ? -1 : 1;
    const along = rnd() * 2 - 1;
    const inset = 1 - rnd() * 0.16;
    const x = (long ? along * 0.95 : side * inset) * (w / 2 - 0.008);
    const z = (long ? side * inset : along * 0.95) * (d / 2 - 0.008);
    const tone = 0.7 + rnd() * 0.3;
    pb.cyl(new THREE.Color(tone, tone * 0.97, tone * 0.92).getHex(), x, crest(x, z) + 0.003, z, 0.0165, 0.0165, 0.0036, 12, {
      rx: long ? side * (0.5 + rnd() * 0.6) : (rnd() - 0.5) * 0.6, rz: long ? (rnd() - 0.5) * 0.6 : -side * (0.5 + rnd() * 0.6)
    });
  }
  const glints = new THREE.BufferGeometry();
  glints.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  return { heap: pb.build(), glints };
}

/** One horizontal section of a moulded vessel: half-sizes come from `w` and `d`, `r` rounds its corners. */
type Section = readonly [w: number, d: number, y: number, r: number];

/** Skin over stacked rounded rectangles. Sections inside one group blend smoothly; groups meet in a crease. */
function mouldedShell(pb: PartBuilder, color: number, groups: ReadonlyArray<readonly Section[]>): void {
  const SEG = 6;
  const ring = ([w, d, y, r]: Section): number[] => {
    const out: number[] = [];
    for (const [sx, sz, from] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) for (let i = 0; i <= SEG; i++) {
      const a = ((from + i / SEG) * Math.PI) / 2;
      out.push(sx * (w / 2 - r) + Math.cos(a) * r, y, sz * (d / 2 - r) + Math.sin(a) * r);
    }
    return out;
  };
  const n = (SEG + 1) * 4;
  for (const group of groups) {
    const pos = group.flatMap(ring);
    const index: number[] = [];
    if (group.length === 1) {
      // A lone section is a floor
      const [, , y] = group[0];
      pos.push(0, y, 0);
      for (let i = 0; i < n; i++) index.push(n, (i + 1) % n, i);
    }
    for (let g = 0; g < group.length - 1; g++) for (let i = 0; i < n; i++) {
      const a = g * n + i;
      const b = g * n + ((i + 1) % n);
      index.push(a, a + n, b, b, a + n, b + n);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
    geo.setIndex(index);
    geo.computeVertexNormals();
    pb.add(geo, color);
  }
}

/** Dolubako: tapered tub, rolled rim and a dished grip flaring out at either short end. `w` and `d` are taken at the mouth. */
function dolubakoShell(w: number, h: number, d: number): THREE.BufferGeometry {
  const pb = new PartBuilder();
  const white = 0xffffff;
  const lip = 0.013;
  const r = d * 0.13;
  mouldedShell(pb, white, [
    [[w * 0.84, d * 0.76, 0, r * 0.7]],
    [[w * 0.84, d * 0.76, 0, r * 0.7], [w * 0.855, d * 0.785, h * 0.05, r * 0.75], [w * 0.885, d * 0.84, h * 0.4, r * 0.8], [w * 0.925, d * 0.9, h * 0.68, r * 0.9]],
    // Step pressed into the wall under the rim
    [[w * 0.925, d * 0.9, h * 0.68, r * 0.9], [w * 0.945, d * 0.935, h * 0.7, r * 0.9], [w * 0.95, d * 0.94, h * 0.78, r * 0.95], [w * 0.985, d * 0.975, h * 0.88, r]],
    [
      [w, d, h * 0.88, r], [w + lip * 1.6, d + lip * 1.6, h * 0.89, r + lip], [w + lip * 2, d + lip * 2, h * 0.94, r + lip], [w + lip * 1.7, d + lip * 1.7, h * 0.985, r + lip],
      [w + lip, d + lip, h, r + lip * 0.5], [w - lip * 0.4, d - lip * 0.4, h * 0.99, r], [w - lip, d - lip, h * 0.95, r]
    ],
    [[w - lip, d - lip, h * 0.95, r], [w * 0.91, d * 0.87, h * 0.5, r * 0.85], [w * 0.84, d * 0.76, h * 0.07, r * 0.7]],
    [[w * 0.84, d * 0.76, h * 0.07, r * 0.7]]
  ]);
  // Ribs down the long sides
  for (const s of [-1, 1]) for (let i = 0; i < 5; i++) {
    pb.box(white, (i - 2) * w * 0.19, h * 0.36, s * d * 0.424, 0.008, h * 0.6, 0.01, { rx: s * Math.atan2(d * 0.07, h * 0.68) });
  }
  // Grips: a shallow dish running out to a raised edge that turns down and back under, wider at its far corners
  const reach = Math.min(0.085, w * 0.145);
  const section: Array<[out: number, lift: number]> = [
    [-0.08, 0.02], [0.08, 0], [0.2, -0.1], [0.4, -0.17], [0.62, -0.16], [0.8, -0.07], [0.91, 0.03], [0.98, 0.02], [1, -0.06], [0.99, -0.3], [0.93, -0.33], [0.88, -0.2], [0.7, -0.27], [0.4, -0.31], [0.1, -0.3]
  ];
  const ROWS = 16;
  for (const s of [-1, 1]) {
    const pos: number[] = [];
    const index: number[] = [];
    section.forEach(([out, lift], k) => {
      for (let i = 0; i <= ROWS; i++) {
        const u = (i / ROWS) * 2 - 1;
        pos.push(
          s * (w / 2 + lip * 0.5 + out * reach * (0.84 + 0.16 * u * u)),
          h * 0.985 + lift * reach + 0.1 * reach * Math.abs(u) ** 6 * Math.max(0, out),
          u * (d / 2 + lip * 0.3) * (0.82 + 0.2 * Math.max(0, out) ** 1.5)
        );
        if (k && i) {
          const a = k * (ROWS + 1) + i;
          const b = a - ROWS - 1;
          if (s > 0) index.push(b - 1, b, a - 1, b, a, a - 1);
          else index.push(b - 1, a - 1, b, b, a - 1, a);
        }
      }
    });
    const grip = new THREE.BufferGeometry();
    grip.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    grip.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
    grip.setIndex(index);
    grip.computeVertexNormals();
    pb.add(grip, white);
  }
  return pb.build();
}

const dolubakoGeometry = new Map<string, { shell: THREE.BufferGeometry; fill: ReturnType<typeof medalHeap> }>();

/** A red medal box whose heap follows the count put into it. The shelf boxes and the one in the protagonist's arms are the same mould. */
export class Dolubako {
  readonly root = new THREE.Group();
  private readonly fill = new THREE.Group();
  private level = 0;

  constructor(lib: MaterialLibrary, w: number, private readonly h: number, d: number, private readonly crest: number) {
    const key = `${w}:${h}:${d}`;
    let geo = dolubakoGeometry.get(key);
    if (!geo) dolubakoGeometry.set(key, (geo = { shell: dolubakoShell(w, h, d), fill: medalHeap(w * 0.93, d * 0.9, crest, 330) }));
    const { mat, glint } = medalMaterials(lib);
    const shell = new THREE.Mesh(geo.shell, lib.dolubakoPlastic());
    const heap = new THREE.Mesh(geo.fill.heap, mat);
    for (const m of [shell, heap]) m.castShadow = m.receiveShadow = true;
    this.fill.add(heap, new THREE.Points(geo.fill.glints, glint));
    this.fill.visible = false;
    this.root.add(shell, this.fill);
  }

  /** Eases towards `medals`; a first handful already covers the floor, 1,500 stand well above the rim. */
  show(medals: number, dt: number): void {
    this.level = damp(this.level, medals > 0 ? 0.1 + 0.9 * Math.min(1, medals / 1500) ** 0.55 : 0, 9, dt);
    this.fill.visible = this.level > 0.03;
    const rise = Math.min(1, this.level * 2.6);
    this.fill.position.y = this.h * (0.3 + 0.52 * rise);
    this.fill.scale.set(0.93 + 0.07 * rise, 0.45 + 0.55 * this.level, 0.9 + 0.1 * rise);
  }
}

/** One pane of the reel glass; it shows its own share of the print that runs right round the window. */
function glassPane(x0: number, x1: number, y0: number, y1: number): THREE.BufferGeometry {
  const G = JUGGLER_GLASS;
  const geo = new THREE.PlaneGeometry(x1 - x0, y1 - y0);
  geo.translate((x0 + x1) / 2, (y0 + y1) / 2, 0);
  const pos = geo.getAttribute('position');
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / G.w + 0.5, (pos.getY(i) - G.bottom) / (G.top - G.bottom));
  return geo;
}

/** The GOGO! lamp is printed on a round-cornered tile; cut to that outline it leaves no black square on the glass. */
function lampTile(size: number, radius: number): THREE.BufferGeometry {
  const k = size / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-k + radius, -k);
  for (const [x, y, a] of [[k - radius, -k + radius, -Math.PI / 2], [k - radius, k - radius, 0], [-k + radius, k - radius, Math.PI / 2], [-k + radius, -k + radius, Math.PI]]) shape.absarc(x, y, radius, a, a + Math.PI / 2, false);
  const geo = new THREE.ShapeGeometry(shape, 8);
  const pos = geo.getAttribute('position');
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / size + 0.5, pos.getY(i) / size + 0.5);
  return geo;
}

/** Everything on a pachislot that never moves, in its own frame, laid out after the house's reference machine. */
function pachislotShell(lib: MaterialLibrary, batch: GeometryBatch): void {
  const red = lib.lacquer(0xb01020);
  const black = lib.flat(0x08080a, 0.3, 0.15);
  const silver = lib.plate(0xaeb3bd, 0.34);
  const chrome = lib.plate();
  const D = JUGGLER_DRUM;
  const lo = D.y - D.window;
  const hi = D.y + D.window;
  const flat = (print: Parameters<MaterialLibrary['jugglerPrint']>[0], w: number, h: number, x: number, y: number, z: number, rx = 0): void => {
    batch.add(lib.jugglerPrint(print), new THREE.PlaneGeometry(w, h), x, y, z, { rx, keepUv: true, cast: false });
  };

  // Carcass, leaving the reel bay open
  batch.box(black, 0, 0.46, 0.195, 0.98, 0.92, 1.09);
  batch.box(black, 0, 1.33, -0.17, 0.98, 0.84, 0.36);
  batch.box(black, 0, (0.92 + lo) / 2, 0.37, 0.98, lo - 0.92, 0.74);
  batch.box(black, 0, (hi + 1.75) / 2, 0.37, 0.98, 1.75 - hi, 0.74);
  for (const s of [-1, 1]) batch.box(black, s * 0.4275, D.y, 0.37, 0.125, D.window * 2, 0.74);
  // Silver cheeks: tray nose, waist, deck, glass and crown in one profile
  const nose: Array<[number, number]> = [
    [-0.35, 0.02], [0.79, 0.02], [0.8, 0.04], [0.8, 0.24], [0.915, 0.31], [0.95, 0.35], [0.958, 0.455], [0.945, 0.472], [0.8, 0.484], [0.782, 0.51], [0.79, 0.88], [0.91, 0.9], [0.93, 0.925],
    [0.93, 1.03], [0.905, 1.055], [0.81, 1.085], [0.775, 1.11], [0.775, 1.53], [0.805, 1.56], [0.805, 1.73], [0.77, 1.78], [-0.35, 1.78]
  ];
  for (const s of [-1, 1]) batch.add(silver, sideProfile(nose, s * 0.516, 0.05), 0, 0, 0);

  // Crown: an emerald light bar glowing inside red translucent plastic, with a royal-blue oval badge
  const crown: Array<[number, number]> = [[-0.35, 1.72], [0.796, 1.72], [0.806, 1.732], [0.792, 1.776], [0.74, 1.786], [-0.35, 1.786]];
  batch.add(red, sideProfile(crown, 0, 0.985), 0, 0, 0);
  const shell = lib.material('juggler-crown-shell', () => new THREE.MeshPhysicalMaterial({ color: 0xff2a30, emissive: 0xff1018, emissiveIntensity: 0.34, roughness: 0.14, clearcoat: 1, transparent: true, opacity: 0.55, depthWrite: false }));
  batch.add(shell, sideProfile([[0.74, 1.722], [0.806, 1.722], [0.82, 1.734], [0.806, 1.779], [0.74, 1.789]], 0, 0.987, 0.004), 0, 0, 0, { cast: false });
  batch.box(chrome, 0, 1.7225, 0.79, 0.985, 0.006, 0.062);
  const bar = new THREE.CapsuleGeometry(0.0185, 0.76, 8, 24);
  bar.scale(1, 1, 0.55);
  batch.add(lib.material('juggler-crown', () => new THREE.MeshStandardMaterial({ color: 0x55ff9e, emissive: 0x1ee870, emissiveIntensity: 0.95, roughness: 0.3, metalness: 0.7 })), bar, 0, 1.7545, 0.817, { rz: Math.PI / 2, cast: false });
  const oval = (mat: THREE.Material, r: number, depth: number): void => {
    const geo = new THREE.CylinderGeometry(r, r, depth, 40);
    geo.rotateX(Math.PI / 2);
    geo.scale(2.5, 1, 1);
    batch.add(mat, geo, 0, 1.7545, 0.824, { cast: false });
  };
  oval(chrome, 0.0178, 0.012);
  oval(lib.material('juggler-crown-badge', () => new THREE.MeshPhysicalMaterial({ color: 0x1044a8, emissive: 0x0a2f86, emissiveIntensity: 0.5, roughness: 0.12, clearcoat: 1 })), 0.0155, 0.018);

  // BIG CHANCE! glass and the silver logo strip under it
  flat('big-chance', 0.965, 0.118, 0, 1.659, 0.782);
  batch.box(silver, 0, 1.597, 0.77, 0.985, 0.012, 0.05);
  flat('logo', 0.965, 0.0521, 0, 1.566, 0.8);
  batch.box(silver, 0, 1.566, 0.77, 0.985, 0.056, 0.055);
  batch.box(chrome, 0, 1.535, 0.775, 0.985, 0.008, 0.05);

  // Reel glass: crimson and royal-blue starburst round the window, pay legend, golden window frame
  const G = JUGGLER_GLASS;
  const bay = { x: D.pitch * 1.5 + 0.006, y0: lo - 0.004, y1: hi + 0.004 };
  for (const pane of [
    glassPane(-G.w / 2, -bay.x, G.bottom, G.top), glassPane(bay.x, G.w / 2, G.bottom, G.top),
    glassPane(-bay.x, bay.x, bay.y1, G.top), glassPane(-bay.x, bay.x, G.bottom, bay.y0)
  ]) batch.add(lib.jugglerPrint('surround'), pane, 0, 0, 0.7414, { keepUv: true, cast: false });
  const spot = (print: keyof typeof JUGGLER_SPOTS & Parameters<MaterialLibrary['jugglerPrint']>[0]): void => {
    const at = JUGGLER_SPOTS[print];
    flat(print, at.w, at.h, at.x, at.y, 0.7425);
  };
  spot('legend');
  const frame = lib.material('juggler-frame', () => new THREE.MeshStandardMaterial({ color: 0xffd82a, emissive: 0xffb800, emissiveIntensity: 0.45, roughness: 0.18 }));
  const white = lib.flat(0xf4f4f6, 0.35);
  const wide = D.pitch * 3 + 0.004;
  for (const s of [-1, 1]) {
    batch.box(white, s * (wide / 2 + 0.003), D.y, 0.746, 0.006, D.window * 2 + 0.01, 0.014);
    batch.box(white, 0, D.y + s * (D.window + 0.001), 0.746, wide, 0.006, 0.014);
    batch.box(frame, s * (wide / 2 + 0.0115), D.y, 0.748, 0.012, D.window * 2 + 0.031, 0.018);
    batch.box(frame, 0, D.y + s * (D.window + 0.0095), 0.748, wide + 0.035, 0.012, 0.018);
    batch.box(black, s * D.pitch * 0.5, D.y, 0.728, 0.011, D.window * 2, 0.02);
    // Lamps behind the glass wash the drums from above and below
    batch.box(lib.emissive(0xfff3da, 1.2), 0, D.y + s * (D.window - 0.003), 0.722, wide, 0.005, 0.02, { cast: false });
  }
  const glass = lib.material('slot-glass', () => new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.07, roughness: 0.03, metalness: 0.2, depthWrite: false }));
  batch.add(glass, new THREE.PlaneGeometry(wide, D.window * 2), 0, D.y, 0.75, { keepUv: true, cast: false, receive: false });
  spot('mascot');
  batch.add(frame, lampTile(JUGGLER_LAMP.size + 0.008, 0.026), JUGGLER_LAMP.x, JUGGLER_LAMP.y, 0.7432, { cast: false });
  spot('stars');
  // The starburst mirrors about the centre line, so its right-hand glints are the same print turned over
  const twin = new THREE.PlaneGeometry(JUGGLER_SPOTS.stars.w, JUGGLER_SPOTS.stars.h);
  const twinUv = twin.getAttribute('uv');
  for (let i = 0; i < twinUv.count; i++) twinUv.setX(i, 1 - twinUv.getX(i));
  batch.add(lib.jugglerPrint('stars'), twin, -JUGGLER_SPOTS.stars.x, JUGGLER_SPOTS.stars.y, 0.7425, { keepUv: true, cast: false });

  // Control deck: silver slope, black insets, lever boss, key lock
  batch.add(silver, sideProfile([[0.7, 0.9], [0.905, 0.9], [0.922, 0.915], [0.922, 1.032], [0.9, 1.05], [0.775, 1.082], [0.7, 1.082]], 0, 0.985), 0, 0, 0);
  batch.box(black, -0.43, JUGGLER_STOP.y, 0.924, 0.11, 0.1, 0.01);
  batch.box(black, 0.39, JUGGLER_STOP.y, 0.924, 0.17, 0.1, 0.01);
  const inset = new THREE.Shape();
  for (const [x, y] of [[-0.215, 0.05], [0.235, 0.05], [0.2, -0.05], [-0.19, -0.05]]) inset.lineTo(x, y);
  batch.add(black, new THREE.ExtrudeGeometry(inset, { depth: 0.008, bevelEnabled: false }), 0, JUGGLER_STOP.y, 0.92);
  batch.cyl(chrome, JUGGLER_LEVER.x, JUGGLER_LEVER.y, 0.928, 0.045, 0.052, 0.022, 28, { rx: Math.PI / 2 });
  batch.cyl(black, JUGGLER_LEVER.x, JUGGLER_LEVER.y, 0.938, 0.03, 0.03, 0.006, 24, { rx: Math.PI / 2 });
  batch.cyl(chrome, 0.4, JUGGLER_STOP.y, 0.932, 0.02, 0.022, 0.014, 22, { rx: Math.PI / 2 });
  batch.box(black, 0.4, JUGGLER_STOP.y, 0.94, 0.005, 0.02, 0.003);
  for (let i = 0; i < 3; i++) cabinetLabel(lib, batch, 'GO!', (i - 1) * JUGGLER_STOP.pitch + 0.066, JUGGLER_STOP.y + 0.034, 0.9295, 0.032, 0.016, '#ffe23a');
  cabinetLabel(lib, batch, '精算', JUGGLER_EJECT.x, JUGGLER_EJECT.y + 0.041, 0.9305, 0.06, 0.017, '#ffffff');
  // The ledge: MAX BET and 1 BET on the left, the medal slot on the right
  const tilt = 0.25;
  const ledge = (x: number, lift: number): [number, number, number] => [x, 1.066 + lift * Math.cos(tilt), 0.838 + lift * Math.sin(tilt)];
  batch.cyl(chrome, ...ledge(-0.33, 0.004), 0.047, 0.05, 0.012, 30, { rx: tilt });
  batch.cyl(lib.emissive(0xf02030, 0.55), ...ledge(-0.33, 0.013), 0.039, 0.041, 0.014, 30, { rx: tilt, cast: false });
  batch.cyl(chrome, ...ledge(-0.225, 0.004), 0.026, 0.029, 0.012, 24, { rx: tilt });
  batch.cyl(lib.flat(0xf2f3f6, 0.25), ...ledge(-0.225, 0.012), 0.02, 0.021, 0.012, 24, { rx: tilt });
  batch.box(chrome, ...ledge(0.37, 0.012), 0.19, 0.024, 0.085, { rx: tilt });
  batch.box(black, ...ledge(0.37, 0.025), 0.11, 0.003, 0.011, { rx: tilt });
  for (const s of [-1, 1]) batch.box(chrome, ...ledge(0.37 + s * 0.068, 0.03), 0.012, 0.022, 0.06, { rx: tilt });

  // Waist glass, speakers and the open medal tray
  flat('waist', 0.965, 0.4386, 0, 0.655, 0.7655);
  for (const s of [-1, 1]) {
    batch.box(silver, 0, 0.655 + s * 0.226, 0.76, 0.985, 0.014, 0.03);
    flat('grille', 0.26, 0.065, s * 0.33, 0.175, 0.7435);
  }
  batch.box(black, 0, 0.175, 0.752, 0.2, 0.05, 0.02);
  const T = JUGGLER_TRAY;
  const basin = lib.flat(0x101013, 0.3, 0.25);
  batch.add(basin, sideProfile([
    [0.73, 0.255], [0.8, 0.255], [0.905, 0.318], [T.front - 0.006, 0.352], [T.front, T.rim - 0.01], [T.front - 0.022, T.rim - 0.01], [0.905, T.y + 0.014], [0.888, T.y], [0.782, T.y - 0.004], [0.774, T.rim - 0.03], [0.73, T.rim - 0.03]
  ], 0, 0.985, 0.003), 0, 0, 0);
  // Rolled chrome rim, a bright bead along the nose and the payout mouth with its lamp
  batch.cyl(silver, 0, T.rim - 0.006, T.front - 0.01, 0.012, 0.012, 0.984, 18, { rz: Math.PI / 2 });
  batch.box(silver, 0, 0.352, T.front + 0.001, 0.96, 0.006, 0.008);
  batch.box(chrome, 0, T.rim - 0.022, 0.776, 0.3, 0.034, 0.008);
  batch.box(black, 0, T.rim - 0.024, 0.7815, 0.27, 0.022, 0.004);
  batch.box(lib.emissive(0xffe2b0, 0.9), 0, T.rim - 0.003, 0.779, 0.86, 0.004, 0.008, { cast: false });
}

/** Ticket-machine style lender beside each cabinet: note slot, IC card slot, two keys and a chute. */
function sandUnit(lib: MaterialLibrary, batch: GeometryBatch, denom: number): void {
  const x = SAND.x;
  batch.box(lib.plate(0x8f949f, 0.35), x, 0.86, 0.2, SAND.w, 1.72, 1.1);
  batch.box(lib.flat(0x111217, 0.35, 0.2), x, 1.3, 0.752, SAND.w - 0.024, 0.78, 0.012);
  const face = lib.canvas(`juggler-sand:${denom}`, 224, 976, (ctx, w, h) => {
    ctx.fillStyle = '#0d0e13';
    ctx.fillRect(0, 0, w, h);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const text = (t: string, y: number, size: number, tone: string): void => {
      ctx.font = `900 ${size}px "Hiragino Sans", "Arial Black", sans-serif`;
      ctx.fillStyle = tone;
      ctx.fillText(t, w / 2, y, w - 16);
    };
    ctx.fillStyle = '#d7b25a';
    ctx.fillRect(0, 0, w, 92);
    text(`${denom}スロ`, 48, 56, '#1a0d08');
    text('紙幣', 142, 34, '#9fe8b8');
    ctx.fillStyle = '#0a3a20';
    ctx.fillRect(16, 172, w - 32, 168);
    ctx.fillStyle = '#35f08a';
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(w / 2 - 26, 196 + i * 20);
      ctx.lineTo(w / 2 + 26, 196 + i * 20);
      ctx.lineTo(w / 2, 212 + i * 20);
      ctx.fill();
    }
    ctx.fillStyle = '#000000';
    ctx.fillRect(28, 280, w - 56, 16);
    text('$1k / $10k', 380, 38, '#ffffff');
    for (const [label, y, tone] of [['貸出', 470, '#1f63d8'], ['返却', 566, '#c0202e']] as const) {
      ctx.beginPath();
      ctx.roundRect(28, y - 36, w - 56, 72, 16);
      ctx.fillStyle = tone;
      ctx.fill();
      text(label, y + 2, 42, '#ffffff');
    }
    text('IC CARD', 664, 34, '#9fd0ff');
    ctx.fillStyle = '#000000';
    ctx.fillRect(28, 700, w - 56, 20);
    ctx.strokeStyle = '#3a6fc4';
    ctx.lineWidth = 5;
    ctx.strokeRect(28, 692, w - 56, 36);
  }, 0.5);
  batch.add(face, new THREE.PlaneGeometry(SAND.w - 0.03, 0.76), x, 1.3, 0.7595, { keepUv: true, cast: false });
  // Nozzle swung over the tray
  batch.box(lib.plate(), x + 0.13, 0.59, 0.85, 0.2, 0.044, 0.05);
  batch.box(lib.plate(), x + 0.05, 0.59, 0.79, 0.05, 0.044, 0.15);
  batch.cyl(lib.plate(), x + 0.215, 0.545, 0.85, 0.023, 0.027, 0.09, 16);
}
const SAND = { x: -0.665, w: 0.205, led: { x: -0.665, y: 1.1655 } } as const;

/** One denomination: three machines in a shared lacquer housing, their lenders, lamp boxes and the sign overhead. */
function buildJugglerIsland(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, p: InteriorPropSpec): void {
  const specs = JUGGLER_MACHINE_SPECS.filter((m) => Math.abs(m.pos.z - p.pos.z) < p.size.z / 2);
  if (specs.length === 0) return;
  const { denom } = specs[0];
  const len = p.size.z;
  const gold = lib.gold();
  const housing = lib.lacquer(0x2a070f);
  const black = lib.flat(0x0c0a0d, 0.35, 0.2);
  fixture(batch, parts, p.pos.x, 0, p.pos.z, JUGGLER_YAW, () => {
    // Back panel, plinth, shelf and cornice run the length of the island
    batch.box(housing, 0, 1.2, -0.58, len, 2.4, 0.44);
    batch.box(black, 0, 0.06, 0.1, len - 0.06, 0.12, 1.3);
    batch.box(lib.flat(0x1a0d12, 0.4, 0.1), 0, 1.79, 0.2, len - 0.1, 0.014, 1.14);
    batch.box(gold, 0, 1.79, 0.775, len - 0.1, 0.014, 0.014);
    batch.box(housing, 0, 2.33, 0.1, len, 0.14, 1.28);
    for (const y of [2.255, 2.405]) batch.box(gold, 0, y, 0.11, len + 0.03, 0.018, 1.3);
    batch.box(lib.emissive(0xffb04a, 0.55), 0, 2.33, 0.745, len - 0.14, 0.02, 0.012, { cast: false });
    for (const s of [-1, 1]) {
      batch.box(housing, s * (len / 2 - 0.05), 1.2, 0.08, 0.1, 2.4, 1.28);
      batch.box(gold, s * (len / 2 - 0.05), 1.2, 0.724, 0.06, 2.3, 0.01);
    }
    // Plain damask on the corridor side
    batch.box(lib.surface('stucco', 0x6a1628, 0.85), 0, 1.25, -0.806, len - 0.6, 1.7, 0.02, { cast: false });
    for (const m of specs) {
      const x = -(m.pos.z - p.pos.z);
      fixture(batch, parts, x, 0, 0, 0, () => {
        pachislotShell(lib, batch);
        sandUnit(lib, batch, denom);
        // Filler between this machine and the next, with the number plate
        batch.box(housing, 0.8975, 0.9, 0.18, 0.69, 1.76, 0.9);
        for (const fx of [0.58, 1.21]) batch.box(gold, fx, 0.95, 0.634, 0.012, 1.6, 0.012);
        const plate = lib.sign(String(m.machineNumber), { width: 0.34, height: 0.16, background: '#14060a', color: '#ffe2a0', border: '#d8a13a', emissive: 0.5 });
        batch.add(plate, new THREE.PlaneGeometry(0.34, 0.16), 0.895, 1.55, 0.637, { keepUv: true, cast: false });
        batch.box(lib.emissive(0xffb45a, 1.3), 0.895, 1.3, 0.634, 0.02, 0.22, 0.012, { cast: false });
        // Lamp box over the shelf
        batch.box(black, 0, DATA_LAMP.y + 0.005, 0.17, DATA_LAMP.w + 0.05, DATA_LAMP.h + 0.03, 1.03);
        // Wedge that tips the medal box towards the seat
        batch.add(black, sideProfile([[DOLUBAKO.z - 0.29, 1.795], [DOLUBAKO.z - 0.04, 1.795], [DOLUBAKO.z - 0.04, 1.8], [DOLUBAKO.z - 0.29, 1.833]], 0, 0.46, 0.002), 0, 0, 0);
        for (const s of [-1, 1]) batch.box(gold, s * (DATA_LAMP.w / 2 + 0.014), DATA_LAMP.y, 0.69, 0.016, DATA_LAMP.h + 0.04, 0.02);
        stool(parts, JUGGLER_SEAT.x, JUGGLER_SEAT.z, 0x8a1422, JUGGLER_SEAT.h);
      });
    }
    // Aisle sign on two rods: both faces, and the ends for anyone walking the row
    const y = 3.75;
    for (const s of [-1, 1]) batch.cyl(gold, s * 1.3, (y + 0.45 + 7) / 2, 0.5, 0.018, 0.018, 7 - y - 0.45, 10, { cast: false });
    batch.box(black, 0, y, 0.5, 3.2, 0.92, 0.9);
    for (const s of [-1, 1]) batch.box(gold, 0, y + s * 0.47, 0.5, 3.28, 0.035, 0.98);
    const face = (w: number): THREE.MeshStandardMaterial => lib.sign(`${denom}スロ`, { width: w, height: 0.84, background: '#12060a', color: '#ffe9b8', glow: '#ff9a3c', border: '#d8a13a', font: 'block', emissive: 0.5 });
    for (const s of [-1, 1]) {
      batch.add(face(3.1), new THREE.PlaneGeometry(3.1, 0.84), 0, y, 0.5 + s * 0.455, { ry: s > 0 ? 0 : Math.PI, keepUv: true, cast: false });
      batch.add(face(0.86), new THREE.PlaneGeometry(0.86, 0.84), s * 1.605, y, 0.5, { ry: (s * Math.PI) / 2, keepUv: true, cast: false });
    }
  });
}

/** Geometry every live machine shares. */
interface JugglerKit {
  drum: THREE.BufferGeometry;
  rod: THREE.BufferGeometry;
  ball: THREE.BufferGeometry;
  cap: THREE.BufferGeometry;
  ring: THREE.BufferGeometry;
  eject: THREE.BufferGeometry;
  tray: ReturnType<typeof medalHeap>;
  halo: THREE.BufferGeometry;
  lamp: THREE.BufferGeometry;
}
let jugglerKit: JugglerKit | null = null;

function sharedJugglerKit(): JugglerKit {
  if (jugglerKit) return jugglerKit;
  // Rod along +Z; positive rotation.x drops the ball
  const rod = new THREE.CylinderGeometry(0.008, 0.01, JUGGLER_LEVER.len, 14);
  rod.rotateX(Math.PI / 2);
  rod.translate(0, 0, JUGGLER_LEVER.len / 2);
  const ball = new THREE.SphereGeometry(0.031, 28, 20);
  ball.translate(0, 0, JUGGLER_LEVER.len);
  const cap = new THREE.CylinderGeometry(0.034, 0.036, 0.03, 32);
  cap.rotateX(Math.PI / 2);
  const eject = new THREE.CylinderGeometry(0.03, 0.032, 0.028, 32);
  eject.rotateX(Math.PI / 2);
  jugglerKit = {
    drum: drumGeometry(JUGGLER_REEL_STOPS, JUGGLER_DRUM.r, JUGGLER_DRUM.w, 5),
    rod, ball, cap, eject,
    ring: new THREE.TorusGeometry(0.043, 0.0068, 10, 32),
    tray: medalHeap(JUGGLER_TRAY.w, JUGGLER_TRAY.d, JUGGLER_TRAY.h, 230),
    halo: new THREE.PlaneGeometry(0.62, 0.62),
    lamp: lampTile(JUGGLER_LAMP.size, 0.023)
  };
  return jugglerKit;
}

const JUGGLER_BETS: JugglerTile[] = ['3', '2', '1'];
const JUGGLER_STATUS: ReadonlyArray<readonly [JugglerTile, keyof JugglerMachineState['statusLamps']]> = [['START', 'start'], ['REPLAY', 'replay'], ['WAIT', 'wait'], ['INSERT|MEDALS', 'insertMedals']];
/** What the gold of a CHANCE-only lamp shimmers towards. */
const SHIMMER = new THREE.Color(0xff55cc);
/** Beyond this the small moving parts are not worth their draw calls. */
const JUGGLER_NEAR = 12;

/** The live half of one machine: reels, lever, buttons, lamps, counters, both medal vessels and the data lamp. */
class JugglerRig {
  readonly group = new THREE.Group();
  /** Pick targets. */
  readonly box = new THREE.Group();
  readonly eject = new THREE.Group();
  readonly id: string;
  readonly at: Vec3;
  distance = Infinity;
  private readonly fine = new THREE.Group();
  private readonly drums: THREE.Mesh[] = [];
  private readonly lever = new THREE.Group();
  private readonly caps: THREE.Mesh[] = [];
  private readonly rings: THREE.Mesh[] = [];
  private readonly ejectCap: THREE.Mesh;
  private readonly tiles: Array<{ mesh: THREE.Mesh; label: JugglerTile; lit: boolean }> = [];
  private readonly lamp: THREE.MeshStandardMaterial;
  private readonly halo: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly led: ReturnType<MaterialLibrary['jugglerReadout']>;
  private readonly data: ReturnType<MaterialLibrary['dataLamp']>;
  private readonly tray = new THREE.Group();
  private readonly dolubako: Dolubako;
  private readonly boxRing: THREE.Object3D;
  private readonly cardLed: THREE.Mesh;
  private readonly cardHalo: THREE.Mesh;
  private trayLevel = 0;
  private glow = 0;
  private lampPower = 1.25;

  constructor(private readonly lib: MaterialLibrary, spec: JugglerMachineSpec) {
    this.id = spec.id;
    this.at = spec.pos;
    this.group.name = spec.id;
    this.group.position.set(spec.pos.x, 0, spec.pos.z);
    this.group.rotation.y = JUGGLER_YAW;
    const kit = sharedJugglerKit();
    const medals = medalMaterials(lib);
    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, cast = false): THREE.Mesh => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = cast;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };
    this.group.add(this.fine);

    REEL_NAMES.forEach((reel, i) => {
      const drum = add(this.group, kit.drum, lib.jugglerReel(reel), (i - 1) * JUGGLER_DRUM.pitch, JUGGLER_DRUM.y, JUGGLER_DRUM.z);
      drum.name = `juggler-reel-${reel}`;
      this.drums.push(drum);
    });

    this.lamp = lib.gogoLamp(spec.id);
    add(this.group, kit.lamp, this.lamp, JUGGLER_LAMP.x, JUGGLER_LAMP.y, JUGGLER_LAMP.z - 0.006);
    this.halo = new THREE.Mesh(kit.halo, lib.material(`juggler-halo:${spec.id}`, () => new THREE.MeshBasicMaterial({ color: 0xff3fae, map: lib.softGlow(), transparent: true, opacity: 0, depthWrite: false, fog: false, blending: THREE.AdditiveBlending })));
    this.halo.position.set(JUGGLER_LAMP.x, JUGGLER_LAMP.y, JUGGLER_LAMP.z + 0.05);
    this.halo.renderOrder = 4;
    this.halo.visible = false;
    this.group.add(this.halo);

    this.led = lib.jugglerReadout(spec.id);
    const led = JUGGLER_SPOTS.readout;
    add(this.fine, new THREE.PlaneGeometry(led.w, led.h), this.led.mat, led.x, led.y, 0.743);
    for (const label of [...JUGGLER_BETS, ...JUGGLER_STATUS.map(([name]) => name)]) {
      const at = JUGGLER_TILE_SPOT[label];
      this.tiles.push({ mesh: add(this.fine, new THREE.PlaneGeometry(at.w, at.h), lib.jugglerTile(label, false), at.x, at.y, 0.7425), label, lit: false });
    }

    for (let i = 0; i < 3; i++) {
      const x = (i - 1) * JUGGLER_STOP.pitch;
      this.rings.push(add(this.fine, kit.ring, this.ringMaterial(false), x, JUGGLER_STOP.y, JUGGLER_STOP.z - 0.008));
      this.caps.push(add(this.fine, kit.cap, lib.plate(0xd9dce2, 0.22), x, JUGGLER_STOP.y, JUGGLER_STOP.z));
    }
    add(this.lever, kit.rod, lib.plate(), 0, 0, 0, true);
    add(this.lever, kit.ball, lib.lacquer(0x0f0d12), 0, 0, 0, true);
    this.lever.position.set(JUGGLER_LEVER.x, JUGGLER_LEVER.y, JUGGLER_LEVER.z);
    this.fine.add(this.lever);

    // Credit-eject: a red cap in a chrome bezel, with a generous invisible target around it
    this.eject.name = `${spec.id}:eject`;
    this.eject.userData = { pickKind: 'juggler_eject', machineId: spec.id };
    this.eject.position.set(JUGGLER_EJECT.x, JUGGLER_EJECT.y - 0.012, JUGGLER_EJECT.z);
    const bezel = add(this.eject, kit.ring, lib.plate(), 0, 0, -0.008);
    bezel.scale.setScalar(0.86);
    this.ejectCap = add(this.eject, kit.eject, lib.material('juggler-eject', () => new THREE.MeshPhysicalMaterial({ color: 0xe0101f, emissive: 0xff1020, emissiveIntensity: 0.55, roughness: 0.2, clearcoat: 1 })), 0, 0, 0);
    const target = add(this.eject, new THREE.BoxGeometry(0.14, 0.13, 0.09), lib.flat(0xffffff), 0, 0, 0.02);
    target.visible = false;
    this.fine.add(this.eject);

    // Lower tray
    this.tray.position.set(JUGGLER_TRAY.x, JUGGLER_TRAY.y, JUGGLER_TRAY.z);
    add(this.tray, kit.tray.heap, medals.mat, 0, 0, 0);
    this.tray.add(new THREE.Points(kit.tray.glints, medals.glint));
    this.tray.visible = false;
    this.fine.add(this.tray);

    // Dolubako on the shelf
    this.box.name = `${spec.id}:dolubako`;
    this.box.userData = { pickKind: 'dolubako', machineId: spec.id };
    this.box.position.set(0, DOLUBAKO.y, DOLUBAKO.z);
    this.box.rotation.x = DOLUBAKO.lean;
    this.dolubako = new Dolubako(lib, DOLUBAKO.w, DOLUBAKO.h, DOLUBAKO.d, DOLUBAKO.crest);
    this.dolubako.root.position.z = -DOLUBAKO.d / 2;
    this.box.add(this.dolubako.root);
    // A thread of light along its foot while there is something to take or to pour in
    const ring = new GeometryBatch();
    ring.box(medals.ring, 0, 0.003, -0.018, DOLUBAKO.w * 0.9, 0.005, 0.005, { cast: false, receive: false });
    [this.boxRing] = ring.build(this.box);
    this.boxRing.visible = false;
    this.group.add(this.box);

    this.data = lib.dataLamp(spec.id, spec.machineNumber);
    add(this.group, new THREE.PlaneGeometry(DATA_LAMP.w, DATA_LAMP.h), this.data.mat, 0, DATA_LAMP.y, DATA_LAMP.z - 0.012);

    // IC card slot: a cyan strip that glows while there is money on the card
    this.cardLed = add(this.fine, new THREE.BoxGeometry(SAND.w - 0.06, 0.009, 0.008), this.cardMaterial(false), SAND.led.x, SAND.led.y - 0.026, 0.764);
    this.cardHalo = add(this.fine, new THREE.PlaneGeometry(0.3, 0.16), lib.material('juggler-card-halo', () => new THREE.MeshBasicMaterial({ color: 0x2fb4ff, map: lib.softGlow(), transparent: true, opacity: 0.7, depthWrite: false, fog: false, blending: THREE.AdditiveBlending })), SAND.led.x, SAND.led.y - 0.02, 0.78);
    this.cardHalo.visible = false;
  }

  private ringMaterial(lit: boolean): THREE.MeshStandardMaterial {
    return this.lib.material(`juggler-stop-ring:${lit}`, () => new THREE.MeshStandardMaterial({ color: lit ? 0xff2436 : 0x7a0f1c, emissive: 0xff1a2e, emissiveIntensity: lit ? 1.5 : 0.08, roughness: 0.3 }));
  }

  private cardMaterial(lit: boolean): THREE.MeshStandardMaterial {
    return this.lib.material(`juggler-card-led:${lit}`, () => new THREE.MeshStandardMaterial({ color: lit ? 0x9fe4ff : 0x1a2c3a, emissive: 0x2fb4ff, emissiveIntensity: lit ? 2.6 : 0.04, roughness: 0.35 }));
  }

  /** 0..1 strength of the lamp, for the light it throws into the hall. */
  get lampGlow(): number {
    return this.glow;
  }

  /** Its colour right now: pink, or whatever a premium announcement makes of it. */
  get lampColor(): THREE.Color {
    return this.halo.material.color;
  }

  /** Tints lamp and halo for the announcement in play; returns how hard the lamp burns. */
  private paintLamp(effect: JugglerPremiumEffect, t: number): number {
    const { color } = this.halo.material;
    if (effect === 'rainbow') {
      const hue = (t * 0.9) % 1;
      this.lamp.emissive.setHSL(hue, 0.95, 0.58);
      color.setHSL(hue, 0.95, 0.62);
      return 1.65;
    }
    if (effect === 'chance_only') {
      color.setHex(0xffd84a).lerp(SHIMMER, 0.5 + 0.5 * Math.sin(t * 10));
      this.lamp.emissive.copy(color);
      return 1.55;
    }
    this.lamp.emissive.setHex(0xffffff);
    color.setHex(0xff3fae);
    return 1.25;
  }

  update(j: JugglerMachineState, focus: Vec3, t: number, dt: number): void {
    this.distance = Math.hypot(focus.x - this.at.x, focus.z - this.at.z);
    this.drums.forEach((d, i) => (d.rotation.x = j.reelAngles[i] % TAU));
    // The lamp snaps on with the relay and lets go softly
    this.glow = j.gogoLit ? 1 : damp(this.glow, 0, 9, dt);
    const beat = 0.9 + 0.1 * Math.sin(t * 9);
    // While it fades the lamp keeps its last colour; once dark it goes back to pink for the next announcement
    if (j.gogoLit) this.lampPower = this.paintLamp(j.premiumEffect ?? 'none', t);
    else if (this.glow <= 0.01) this.lampPower = this.paintLamp('none', t);
    this.lamp.emissiveIntensity = this.glow * this.lampPower * beat;
    this.halo.visible = this.glow > 0.01;
    this.halo.material.opacity = this.glow * 0.3 * beat;
    this.data.show(j.dataLamp);
    this.data.mat.emissiveIntensity = j.activeBonus ? 1 + 0.25 * Math.sin(t * 12) : 0.95;

    // Medals ease to their new level instead of jumping
    const level = (n: number, full: number): number => (n > 0 ? 0.16 + 0.84 * Math.min(1, n / full) ** 0.62 : 0);
    this.dolubako.show(j.dolubakoMedals, dt);
    this.boxRing.visible = j.dolubakoMedals > 0 || j.trayMedals >= 50;

    this.fine.visible = this.distance < JUGGLER_NEAR;
    if (!this.fine.visible) return;
    this.trayLevel = damp(this.trayLevel, level(j.trayMedals, 400), 9, dt);
    this.tray.visible = this.trayLevel > 0.02;
    this.tray.scale.set(0.5 + 0.5 * Math.min(1, this.trayLevel * 1.6), Math.max(0.05, this.trayLevel), 0.94 + 0.06 * this.trayLevel);

    this.lever.rotation.x = JUGGLER_LEVER.rest + clamp01(j.leverPull) * JUGGLER_LEVER.swing;
    for (let i = 0; i < 3; i++) {
      this.caps[i].position.z = JUGGLER_STOP.z - clamp01(j.buttonPress[i]) * JUGGLER_STOP.travel;
      this.rings[i].material = this.ringMaterial(j.reelSpinning[i]);
    }
    this.ejectCap.position.z = -clamp01(j.ejectButtonPress) * 0.014;
    this.tiles.forEach((tile, i) => {
      // 3 over 2 over 1: a two-medal bonus game leaves the top one dark
      const lit = i < 3 ? j.betMedals >= Number(tile.label) : j.statusLamps[JUGGLER_STATUS[i - 3][1]];
      if (lit === tile.lit) return;
      tile.lit = lit;
      tile.mesh.material = this.lib.jugglerTile(tile.label, lit);
    });
    const card = j.icCardBalance > 0;
    this.cardLed.material = this.cardMaterial(card);
    this.cardHalo.visible = card;
    const blank = (v: number, n: number): string => (v > 0 ? String(Math.floor(v)).slice(-n) : '').padStart(n, ' ');
    this.led.show(String(Math.max(0, Math.min(50, Math.floor(j.credit)))).padStart(2, '0'), blank(j.bonusCountDisplay, 3), blank(j.payoutDisplay, 2));
  }
}

interface TableCard {
  mesh: THREE.Mesh;
  key: string;
  x: number;
}

/** Cards that leave the shoe, land in a fan and turn over; chips in the betting circle. */
class BlackjackRig {
  readonly group = new THREE.Group();
  private readonly hands: Record<'player' | 'dealer', TableCard[]> = { player: [], dealer: [] };
  private readonly bet: ChipPile;
  private readonly second: ChipPile;
  private readonly payout: ChipPile;
  private readonly spot = new THREE.Vector3();
  private readonly shoe = new THREE.Vector3(SHOE.x - BJ.x, SHOE.y - BJ.y, SHOE.z - BJ.z);
  /** The hole card as drawn; a bust reveals it at once, but the card still has to turn. */
  private flip = 0;

  constructor(private readonly lib: MaterialLibrary) {
    this.group.position.set(BJ.x, BJ.y, BJ.z);
    const geo = cardGeometry();
    for (const who of ['player', 'dealer'] as const) for (let i = 0; i < MAX_HAND; i++) {
      const mesh = new THREE.Mesh(geo, [lib.cardBack(), lib.cardBack()]);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.visible = false;
      this.group.add(mesh);
      this.hands[who].push({ mesh, key: '', x: 0 });
    }
    [this.bet, this.second, this.payout] = [new ChipPile(lib), new ChipPile(lib), new ChipPile(lib)];
    this.group.add(this.bet.group, this.second.group, this.payout.group);
  }

  private lay(who: 'player' | 'dealer', cards: readonly PlayingCard[], anim: readonly number[], dt: number): void {
    const home = HANDS[who];
    const gap = Math.min(CARD_GAP, (CARD_GAP * 4) / Math.max(1, cards.length - 1));
    this.hands[who].forEach((slot, i) => {
      const card = cards[i];
      const a = card ? anim[i] ?? 1 : 0;
      slot.mesh.visible = card !== undefined && a > 0;
      if (!card) {
        slot.key = '';
        return;
      }
      const key = card.rank + card.suit;
      const x = home.x + i * gap;
      if (slot.key !== key) {
        slot.key = key;
        slot.x = x;
        slot.mesh.material = [this.lib.cardFace(card), this.lib.cardBack()];
      }
      slot.x = damp(slot.x, x, 12, dt);
      const hole = who === 'dealer' && i === 1;
      const e = smooth(0, 1, a);
      // Dealt cards show their face on the way in; the hole card keeps it down until the reveal
      const shown = hole ? this.flip : smooth(0.4, 0.92, a);
      const lift = Math.sin(a * Math.PI) * 0.2 + (hole ? Math.sin(this.flip * Math.PI) * 0.24 : 0);
      const rest = 0.035 + (CARD.h / 2) * Math.sin(CARD_TILT) + i * 0.008;
      const { mesh } = slot;
      mesh.position.set(
        THREE.MathUtils.lerp(this.shoe.x, slot.x, e),
        THREE.MathUtils.lerp(this.shoe.y, rest, e) + lift,
        THREE.MathUtils.lerp(this.shoe.z, home.z, e)
      );
      mesh.rotation.set(CARD_TILT * e, THREE.MathUtils.lerp(-0.9, (1 - i) * 0.035, e), Math.PI * (1 - shown));
    });
  }

  update(c: CasinoState, dt: number): void {
    const want = c.bjDealerHand.length < 2 ? 0 : clamp01(c.bjHoleFlipProgress);
    this.flip = want < this.flip ? want : Math.min(want, this.flip + dt / 0.3);
    this.lay('player', c.bjPlayerHand, c.bjPlayerCardAnim, dt);
    this.lay('dealer', c.bjDealerHand, c.bjDealerCardAnim, dt);

    const { bet, double } = BJ_FELT;
    const settled = c.bjPhase === 'settled';
    const lost = settled && c.bjStatus === 'lose';
    const won = settled && (c.bjStatus === 'win' || c.bjStatus === 'blackjack');
    const stake = c.bjPhase === 'idle' ? 0 : c.bjBet / (c.bjDoubled ? 2 : 1);
    const put = (pile: ChipPile, amount: number, x: number, z: number): void => {
      // A lost stake is raked in to the dealer's tray
      if (lost) this.spot.set(0.75, 0.05, -0.98);
      else this.spot.set(x, 0.006, z);
      pile.update(amount, this.spot, lost ? dt * 0.35 : dt);
    };
    put(this.bet, stake, bet.x, bet.z);
    put(this.second, c.bjDoubled ? stake : 0, double.x, double.z);
    put(this.payout, won ? stake : 0, bet.x - 0.42, bet.z + 0.03);
  }
}

/** Bowl, spinning rotor, ivory ball and the lit betting layout. */
class RouletteRig {
  readonly group = new THREE.Group();
  private readonly rotor = new THREE.Group();
  private readonly ball: THREE.Mesh;
  private readonly win: THREE.Mesh;
  private readonly winMat: THREE.MeshBasicMaterial;
  private readonly frames = new Map<RouletteBetType, THREE.Mesh>();
  private readonly dolly: THREE.Mesh;
  private readonly chips: ChipPile;
  private readonly spot = new THREE.Vector3();

  constructor(lib: MaterialLibrary) {
    const bowl = new THREE.Group();
    bowl.position.set(WHEEL.x, WHEEL.y, WHEEL.z);
    bowl.rotation.z = WHEEL.tilt;
    this.group.add(bowl);
    const wood = lib.material('roulette-bowl', () => new THREE.MeshPhysicalMaterial({ color: 0x6b2c14, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.12, side: THREE.DoubleSide }));
    const batch = new GeometryBatch();
    const lathe = (pts: Array<[number, number]>): THREE.BufferGeometry => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 72);
    batch.add(wood, lathe([[0.94, -0.5], [1.02, -0.05], [1.06, 0.04], [1.06, 0.14], [1.045, 0.17], [1.025, 0.175], [1.01, 0.15], [1.003, 0.11], [0.95, 0.085], [0.87, 0.012], [0.845, -0.03]]), 0, 0, 0);
    const brass = lib.material('roulette-brass', () => new THREE.MeshStandardMaterial({ color: 0xf2c14e, roughness: 0.2, metalness: 0.9, emissive: 0x6a4204, emissiveIntensity: 0.45 }));
    for (const [r, y, tube] of [[1.035, 0.178, 0.014], [1.006, 0.135, 0.008], [0.856, 0.012, 0.009]]) batch.add(brass, new THREE.TorusGeometry(r, tube, 8, 90), 0, y, 0, { rx: Math.PI / 2, cast: false });
    for (let i = 0; i < 8; i++) {
      const a = ((i + 0.5) / 8) * TAU;
      const d = new THREE.OctahedronGeometry(0.05);
      if (i % 2) d.scale(1, 0.32, 0.42);
      else d.scale(0.42, 0.32, 1);
      d.rotateZ(0.5);
      batch.add(brass, d, Math.cos(a) * 0.908, 0.056, Math.sin(a) * 0.908, { ry: -a, cast: false });
    }
    batch.build(bowl);

    // Rotor: local angle grows clockwise seen from above, x = cos, z = sin
    const spin = new GeometryBatch();
    const disc = new THREE.CircleGeometry(ROTOR.rim, 74);
    disc.rotateX(-Math.PI / 2);
    spin.add(lib.rouletteRotor(), disc, 0, 0, 0, { keepUv: true, cast: false });
    const step = TAU / EUROPEAN_ROULETTE_WHEEL.length;
    const mid = (ROTOR.ring + ROTOR.pocket) / 2;
    for (let i = 0; i < EUROPEAN_ROULETTE_WHEEL.length; i++) {
      const a = (i + 0.5) * step;
      spin.box(brass, Math.cos(a) * mid, 0.014, Math.sin(a) * mid, ROTOR.ring - ROTOR.pocket, 0.028, 0.006, { ry: -a, cast: false });
    }
    for (const r of [ROTOR.ring, ROTOR.pocket]) spin.add(brass, new THREE.TorusGeometry(r, 0.007, 6, 74), 0, 0.012, 0, { rx: Math.PI / 2, cast: false });
    spin.add(wood, lathe([[ROTOR.pocket, 0.0], [ROTOR.pocket - 0.01, 0.03], [0.32, 0.065], [0.12, 0.11], [0.08, 0.12]]), 0, 0, 0, { cast: false });
    spin.add(brass, lathe([[0.1, 0.1], [0.085, 0.13], [0.045, 0.15], [0.035, 0.2], [0.06, 0.225], [0.04, 0.25], [0.022, 0.27], [0, 0.3]]), 0, 0, 0);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      spin.box(brass, Math.cos(a) * 0.12, 0.205, Math.sin(a) * 0.12, 0.2, 0.02, 0.024, { ry: -a });
      spin.add(brass, new THREE.SphereGeometry(0.034, 14, 10), Math.cos(a) * 0.23, 0.205, Math.sin(a) * 0.23);
    }
    spin.build(this.rotor);
    // Gilt frame around the winning pocket
    this.winMat = new THREE.MeshBasicMaterial({ color: 0xffd54a, transparent: true, toneMapped: false, depthWrite: false, side: THREE.DoubleSide });
    const frame = new GeometryBatch();
    for (const [r0, r1] of [[ROTOR.rim - 0.014, ROTOR.rim], [ROTOR.pocket, ROTOR.pocket + 0.014]]) {
      const arc = new THREE.RingGeometry(r0, r1, 8, 1, -step / 2, step);
      arc.rotateX(-Math.PI / 2);
      frame.add(this.winMat, arc, 0, 0.032, 0, { keepUv: true, cast: false, receive: false });
    }
    for (const s of [-0.5, 0.5]) {
      const r = (ROTOR.rim + ROTOR.pocket) / 2;
      frame.box(this.winMat, Math.cos(s * step) * r, 0.032, Math.sin(s * step) * r, ROTOR.rim - ROTOR.pocket, 0.003, 0.012, { ry: -s * step, cast: false, receive: false });
    }
    [this.win] = frame.build(this.rotor);
    bowl.add(this.rotor);

    this.ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 24, 18), lib.material('ivory-ball', () => new THREE.MeshPhysicalMaterial({ color: 0xfffdf2, roughness: 0.12, clearcoat: 1, emissive: 0xfff2d8, emissiveIntensity: 0.4 })));
    this.ball.castShadow = true;
    bowl.add(this.ball);

    // Layout glow: one frame per zone
    for (const [type, z] of Object.entries(ROULETTE_ZONES) as Array<[RouletteBetType, (typeof ROULETTE_ZONES)[RouletteBetType]]>) {
      const fb = new GeometryBatch();
      const uc = (z.u0 + z.u1) / 2 - ROULETTE_FELT.w / 2;
      const vc = (z.v0 + z.v1) / 2 - ROULETTE_FELT.d / 2;
      const du = z.u1 - z.u0;
      const dv = z.v1 - z.v0;
      const o = { cast: false, receive: false };
      for (const s of [-0.5, 0.5]) {
        fb.box(this.winMat, vc, 0, uc + s * du, dv + 0.035, 0.012, 0.035, o);
        fb.box(this.winMat, vc + s * dv, 0, uc, 0.035, 0.012, du + 0.035, o);
      }
      const [m] = fb.build(this.group);
      m.position.set(FELT.x, FELT.y + 0.006, FELT.z);
      m.visible = false;
      this.frames.set(type, m);
    }
    const marker = new PartBuilder();
    marker.cyl(0xf6d27a, 0, 0.05, 0, 0.022, 0.05, 0.1, 18);
    marker.sphere(0xf6d27a, 0, 0.115, 0, 0.03);
    this.dolly = marker.mesh(lib.chrome());
    this.chips = new ChipPile(lib);
    this.group.add(this.dolly, this.chips.group);
  }

  update(c: CasinoState, t: number, dt: number): void {
    // Clockwise angles from above are negative turns about +Y
    this.rotor.rotation.y = -c.rouletteWheelAngle;
    const r = c.rouletteBallRadius * BALL_TRACK;
    // Never let the ball sink into the sloping bowl between track and rotor
    const slope = clamp01((r - 0.87) / (0.95 - 0.87)) * 0.085;
    this.ball.position.set(Math.cos(c.rouletteBallAngle) * r, BALL_R + Math.max(c.rouletteBallHeight, slope), Math.sin(c.rouletteBallAngle) * r);

    const n = c.rouletteNumber;
    const settled = c.roulettePhase === 'settled' && n !== null;
    this.winMat.opacity = 0.72 + 0.28 * Math.sin(t * 8);
    this.win.visible = this.dolly.visible = settled;
    for (const [type, m] of this.frames) m.visible = settled && zoneWins(type, n);
    if (settled) {
      this.win.rotation.y = -(EUROPEAN_ROULETTE_WHEEL as readonly number[]).indexOf(n) * (TAU / EUROPEAN_ROULETTE_WHEEL.length);
      const cell = rouletteCell(n);
      this.dolly.position.set(FELT.x + cell.v - ROULETTE_FELT.d / 2, FELT.y, FELT.z + cell.u - ROULETTE_FELT.w / 2);
    }
    const rolling = c.roulettePhase === 'spinning' || c.roulettePhase === 'dropping';
    const zone = rolling && c.rouletteBetType ? c.rouletteBetType : rouletteStake.zone;
    this.chips.update(rolling ? c.rouletteBet : rouletteStake.bet, rouletteChipSpot(zone, this.spot), dt);
  }
}

function zoneWins(type: RouletteBetType, n: number): boolean {
  switch (type) {
    case 'green': return n === 0;
    case 'red': return RED_NUMBERS.has(n);
    case 'black': return n > 0 && !RED_NUMBERS.has(n);
    case 'even': return n > 0 && n % 2 === 0;
    case 'odd': return n % 2 === 1;
    case 'low12': return n >= 1 && n <= 12;
    case 'mid12': return n >= 13 && n <= 24;
    case 'high12': return n >= 25;
  }
}

/* ------------------------------ card room --------------------------- */

const POKER = { x: -6.5, y: 1.02, z: 2 } as const;
const BACCARAT = { x: 6.5, y: 1.02, z: 2 } as const;
/** Where the decks sit, table space: on the dealer's right hand. */
const CARD_SHOE = { x: -1.55, y: 0.12, z: -0.72 } as const;
/** Shoe mouth and the middle of the spread, for the dealer's hand. */
export const CARD_TABLES = {
  poker: { shoe: new THREE.Vector3(POKER.x + CARD_SHOE.x, POKER.y + 0.14, POKER.z + CARD_SHOE.z), spread: new THREE.Vector3(POKER.x, POKER.y + 0.12, POKER.z - 0.5) },
  baccarat: { shoe: new THREE.Vector3(BACCARAT.x + CARD_SHOE.x, BACCARAT.y + 0.14, BACCARAT.z + CARD_SHOE.z), spread: new THREE.Vector3(BACCARAT.x, BACCARAT.y + 0.12, BACCARAT.z - 0.5) }
} as const;
/** Cards lie on shallow easels so the view over the player's shoulder can read them. */
const EASEL = 0.3;

/** A racetrack table: padded rail, printed cloth, chip tray, easels for the hands and seats for the other players. */
function buildCardTable(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, p: InteriorPropSpec): void {
  const { x: w, y: h, z: d } = p.size;
  const poker = p.kind === 'poker_table';
  const felt = poker ? POKER_FELT : BACCARAT_FELT;
  const track = (tw: number, td: number, corner: number): THREE.Shape => {
    const s = new THREE.Shape();
    const [a, b, r] = [tw / 2, td / 2, corner];
    s.moveTo(-a + r, -b);
    s.lineTo(a - r, -b);
    s.absarc(a - r, -b + r, r, -Math.PI / 2, 0, false);
    s.lineTo(a, b - r);
    s.absarc(a - r, b - r, r, 0, Math.PI / 2, false);
    s.lineTo(-a + r, b);
    s.absarc(-a + r, b - r, r, Math.PI / 2, Math.PI, false);
    s.lineTo(-a, -b + r);
    s.absarc(-a + r, -b + r, r, Math.PI, Math.PI * 1.5, false);
    return s;
  };
  const corner = poker ? 0.96 : 0.5;
  fixture(batch, parts, p.pos.x, p.pos.y - h / 2, p.pos.z, 0, () => {
    const wood = lib.surface('wood', poker ? 0x5a2f1c : 0x3a2030, 0.45);
    const slab = new THREE.ExtrudeGeometry(track(w - 0.12, d - 0.12, corner), { depth: 0.1, bevelEnabled: false, curveSegments: 20 });
    slab.rotateX(-Math.PI / 2);
    batch.add(wood, slab, 0, h - 0.1, 0);
    const cloth = new THREE.ShapeGeometry(track(w - 0.3, d - 0.3, corner - 0.08), 20);
    const pos = cloth.getAttribute('position');
    const uv = cloth.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / felt.w + 0.5, pos.getY(i) / felt.d + 0.5);
    cloth.rotateX(-Math.PI / 2);
    batch.add(poker ? lib.pokerFelt() : lib.baccaratFelt(), cloth, 0, h + 0.004, 0, { keepUv: true, cast: false });
    // Leather rail as a tube swept round the track
    const outline = track(w - 0.16, d - 0.16, corner).getSpacedPoints(96).map((v) => new THREE.Vector3(v.x, 0, v.y));
    outline.pop();
    parts.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(outline, true), 128, 0.085, 10, true), poker ? 0x2a1410 : 0x14182e, 0, h + 0.02, 0);
    for (const s of [-1, 1]) {
      parts.cyl(0x4a2415, s * w * 0.26, (h - 0.1) / 2, 0, 0.2, 0.36, h - 0.1, 18);
      parts.cyl(0xd8a13a, s * w * 0.26, 0.05, 0, 0.44, 0.48, 0.08, 22);
    }
    // Dealer's bank
    parts.box(0x2a2430, 0.15, h + 0.02, -d / 2 + 0.3, 1.1, 0.05, 0.2);
    for (let i = 0; i < 7; i++) for (let k = 0; k < 4; k++) parts.cyl(CHIP_TONES[i % 5], -0.27 + i * 0.14, h + 0.07, -d / 2 + 0.24 + k * 0.034, 0.05, 0.05, 0.028, 12, { rx: Math.PI / 2 });
    // Deck or shoe
    batch.at(CARD_SHOE.x, h, CARD_SHOE.z, -0.5, () => {
      batch.box(lib.flat(poker ? 0x1a0d10 : 0x101a3a, 0.35, 0.2), 0, 0.085, 0, 0.3, 0.15, 0.44, { rx: 0.12 });
      for (const s of [-1, 1]) batch.box(lib.gold(), s * 0.158, 0.095, 0, 0.02, 0.19, 0.46, { rx: 0.12 });
      batch.box(lib.flat(0xfffaf0, 0.6), 0, 0.08, 0.22, 0.27, 0.1, 0.012, { rx: -0.6 });
    });
    const easel = (cx: number, z: number, len: number): void => {
      batch.box(lib.flat(poker ? 0x0a3a28 : 0x0c1f58, 0.7, 0.05), cx, h + 0.014 + (CARD.h / 2) * Math.sin(EASEL), z, len, 0.014, CARD.h + 0.02, { rx: EASEL });
      batch.box(lib.gold(), cx, h + 0.016, z + (CARD.h / 2 + 0.012) * Math.cos(EASEL), len, 0.026, 0.012);
    };
    if (poker) {
      easel(0, POKER_FELT.board.z, 5 * POKER_FELT.board.gap + 0.02);
      for (const { z } of [POKER_HANDS.player, POKER_HANDS.dealer]) easel(0, z, 0.72);
    } else for (const { x: hx, z } of [BACCARAT_FELT.player, BACCARAT_FELT.banker]) easel(hx + 0.33, z, 1.06);
    for (const [sx, sz] of poker ? [[-1.7, 1.55], [1.7, 1.55], [-2.75, 0.3], [2.75, 0.3]] : [[-1.75, 1.6], [1.75, 1.6]]) stool(parts, sx, sz, poker ? 0x1d5a3e : 0x1c3a8a, 0.66);
    // A few stacks in front of the empty seats
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) chipStack(parts, s * (1.42 + i * 0.13), h + 0.008, 0.7 - (i % 2) * 0.1, 3 + ((i * 5) % 6), CHIP_TONES[(i + (s > 0 ? 2 : 0)) % 5]);
  });
}

const POKER_HANDS = { player: { x: -0.17, z: 0.66 }, dealer: { x: -0.17, z: -0.72 } } as const;

/** One fan of cards. Anything newly dealt leaves the shoe by itself, so it needs no timing from the simulation. */
class DealtHand {
  private readonly slots: Array<{ mesh: THREE.Mesh; key: string; wait: number; fly: number; turn: number }> = [];

  constructor(private readonly lib: MaterialLibrary, parent: THREE.Object3D, geo: THREE.BufferGeometry, max: number, private readonly home: { x: number; z: number }, private readonly gap: number) {
    for (let i = 0; i < max; i++) {
      const mesh = new THREE.Mesh(geo, [lib.cardBack(), lib.cardBack()]);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.visible = false;
      parent.add(mesh);
      this.slots.push({ mesh, key: '', wait: 0, fly: 0, turn: 0 });
    }
  }

  /** `queue(k)` is the delay in seconds of the k-th card to arrive in this frame. */
  lay(cards: readonly PlayingCard[], faceDown: boolean, dt: number, queue: (i: number) => number, rush = false): void {
    let fresh = 0;
    this.slots.forEach((slot, i) => {
      const card = cards[i];
      const { mesh } = slot;
      if (!card) {
        slot.key = '';
        mesh.visible = false;
        return;
      }
      const key = card.rank + card.suit;
      if (slot.key !== key) {
        slot.key = key;
        slot.wait = queue(fresh++);
        slot.fly = slot.turn = 0;
      }
      // A face-down card never carries its print, so no reflection or angle can give it away
      mesh.material = [faceDown && slot.turn === 0 ? this.lib.cardBack() : this.lib.cardFace(card), this.lib.cardBack()];
      slot.wait = rush ? 0 : Math.max(0, slot.wait - dt);
      if (slot.wait === 0) slot.fly = Math.min(1, slot.fly + dt / 0.38);
      if (!faceDown && slot.fly > 0.45) slot.turn = Math.min(1, slot.turn + dt / 0.28);
      else if (faceDown) slot.turn = 0;
      mesh.visible = slot.fly > 0;
      const e = smooth(0, 1, slot.fly);
      const f = smooth(0, 1, slot.turn);
      const rest = 0.032 + (CARD.h / 2) * Math.sin(EASEL);
      mesh.position.set(
        THREE.MathUtils.lerp(CARD_SHOE.x, this.home.x + i * this.gap, e),
        THREE.MathUtils.lerp(CARD_SHOE.y, rest, e) + Math.sin(slot.fly * Math.PI) * 0.16 + Math.sin(f * Math.PI) * 0.17,
        THREE.MathUtils.lerp(CARD_SHOE.z, this.home.z, e)
      );
      mesh.rotation.set(EASEL * e, THREE.MathUtils.lerp(-0.9, (1 - i) * 0.02, e), Math.PI * (1 - f));
    });
  }
}

/** Hold'em against the house: two hands, the board, the pot and the player's stake. */
class PokerRig {
  readonly group = new THREE.Group();
  private readonly player: DealtHand;
  private readonly dealer: DealtHand;
  private readonly board: DealtHand;
  private readonly pot: ChipPile;
  private readonly bet: ChipPile;
  private readonly spot = new THREE.Vector3();

  constructor(lib: MaterialLibrary) {
    this.group.position.set(POKER.x, POKER.y, POKER.z);
    const geo = cardGeometry();
    this.player = new DealtHand(lib, this.group, geo, 2, POKER_HANDS.player, 0.34);
    this.dealer = new DealtHand(lib, this.group, geo, 2, POKER_HANDS.dealer, 0.34);
    this.board = new DealtHand(lib, this.group, geo, 5, { x: -2 * POKER_FELT.board.gap, z: POKER_FELT.board.z }, POKER_FELT.board.gap);
    [this.pot, this.bet] = [new ChipPile(lib), new ChipPile(lib)];
    this.group.add(this.pot.group, this.bet.group);
  }

  update(p: PokerState, dt: number): void {
    this.player.lay(p.playerCards, false, dt, (i) => i * 0.36);
    this.dealer.lay(p.dealerCards, p.dealerCardsHidden, dt, (i) => 0.18 + i * 0.36);
    this.board.lay(p.communityCards, false, dt, (i) => i * 0.2);
    const over = p.phase === 'showdown';
    const live = p.phase !== 'idle';
    const won = over && p.lastDelta > 0;
    const lost = over && p.lastDelta < 0;
    const { pot, bet } = POKER_FELT;
    // The pot slides to whoever took it
    this.pot.update(live ? p.pot : 0, won ? this.spot.set(0.75, 0.006, 0.72) : lost ? this.spot.set(0.15, 0.05, -0.95) : this.spot.set(pot.x, 0.006, pot.z), over ? dt * 0.35 : dt);
    this.bet.update(live && !over ? p.playerBet : 0, this.spot.set(bet.x, 0.006, bet.z), dt);
  }
}

/** Punto banco: PLAYER and BANKER hands side by side and a stake on one of three zones. */
class BaccaratRig {
  readonly group = new THREE.Group();
  private readonly player: DealtHand;
  private readonly banker: DealtHand;
  private readonly bet: ChipPile;
  private readonly payout: ChipPile;
  private readonly glow: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly spot = new THREE.Vector3();
  private time = 0;

  constructor(lib: MaterialLibrary) {
    this.group.position.set(BACCARAT.x, BACCARAT.y, BACCARAT.z);
    const geo = cardGeometry();
    this.player = new DealtHand(lib, this.group, geo, 3, { x: BACCARAT_FELT.player.x, z: BACCARAT_FELT.player.z }, 0.33);
    this.banker = new DealtHand(lib, this.group, geo, 3, { x: BACCARAT_FELT.banker.x, z: BACCARAT_FELT.banker.z }, 0.33);
    [this.bet, this.payout] = [new ChipPile(lib), new ChipPile(lib)];
    const plane = new THREE.PlaneGeometry(1.25, 0.72);
    plane.rotateX(-Math.PI / 2);
    this.glow = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ color: 0xffd45a, map: lib.softGlow(), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.glow.renderOrder = 3;
    this.group.add(this.bet.group, this.payout.group, this.glow);
  }

  update(b: BaccaratState, dt: number): void {
    this.time += dt;
    const settled = b.phase === 'settled';
    // Player, banker, player, banker, then the third cards
    this.player.lay(b.playerCards, false, dt, (i) => i * 0.44, settled);
    this.banker.lay(b.bankerCards, false, dt, (i) => 0.22 + i * 0.44, settled);
    const zone = BACCARAT_FELT.bet[b.betSide ?? 'player'];
    const won = settled && b.lastDelta > 0;
    const lost = settled && b.lastDelta < 0;
    const stake = b.phase === 'idle' || !b.betSide ? 0 : b.bet;
    this.bet.update(stake, lost ? this.spot.set(0.15, 0.05, -0.95) : this.spot.set(zone.x - 0.33, 0.006, zone.z), lost ? dt * 0.35 : dt);
    this.payout.update(won ? b.lastDelta : 0, this.spot.set(zone.x - 0.33, 0.006, zone.z + 0.24), dt);
    this.glow.visible = settled && b.winner !== null;
    if (b.winner) {
      const w = BACCARAT_FELT.bet[b.winner];
      this.glow.position.set(w.x, 0.016, w.z);
      this.glow.material.opacity = 0.4 + 0.25 * Math.sin(this.time * 7);
    }
  }
}

/* --------------------------- cash-out points ------------------------ */

/** Prize bar sealed in its clear case, the way the counter hands them over. Lies flat, face up, at the local origin. */
function prizeBar(lib: MaterialLibrary, batch: GeometryBatch, x: number, y: number, z: number, large: boolean, rx = 0): void {
  const [w, h] = large ? [0.2, 0.13] : [0.13, 0.085];
  batch.box(lib.flat(large ? 0x7a0f22 : 0x16356e, 0.5, 0.1), x, y, z, w, 0.018, h, { rx });
  batch.box(lib.gold(), x, y + 0.014, z, w * 0.66, 0.018, h * 0.62, { rx, cast: false });
}

/** Prize exchange: glass counter of gold, velvet shelves behind. Local +Z faces the guests. */
function buildPrizeExchange(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, p: InteriorPropSpec): void {
  const { x: d, y: h, z: w } = p.size;
  fixture(batch, parts, p.pos.x, p.pos.y - h / 2, p.pos.z, -Math.PI / 2, () => {
    const gold = lib.gold();
    const wood = lib.surface('wood', 0x3a1a14, 0.45);
    batch.box(wood, 0, 0.36, 0, w, 0.72, d);
    for (let i = 0; i < 6; i++) batch.box(gold, (i - 2.5) * (w / 6), 0.38, d / 2 + 0.006, w / 6 - 0.16, 0.44, 0.014, { cast: false });
    batch.box(lib.flat(0x1c0508, 0.9), 0, 0.735, 0.25, w - 0.08, 0.03, d - 0.6);
    // Display case: lit from under its brass lid
    for (const s of [-1, 1]) {
      batch.box(gold, s * (w / 2 - 0.02), (0.72 + h) / 2, d / 2 - 0.03, 0.035, h - 0.72, 0.035);
      batch.box(gold, s * (w / 2 - 0.02), (0.72 + h) / 2, -0.35, 0.035, h - 0.72, 0.035);
    }
    batch.box(lib.emissive(0xffe2b0, 2), 0, h - 0.07, d / 2 - 0.09, w - 0.12, 0.018, 0.03, { cast: false });
    batch.box(gold, 0, h - 0.045, d / 2 - 0.03, w, 0.025, 0.04);
    batch.box(lib.surface('marble', 0xf0e0c4, 0.3), 0, h - 0.02, -0.62, w, 0.05, d - 1.24);
    const glass = lib.glass(0xe8f6ff, 0.14);
    batch.box(glass, 0, h - 0.02, 0.33, w, 0.016, 1.3, { cast: false });
    batch.box(glass, 0, (0.74 + h) / 2, d / 2 - 0.02, w - 0.05, h - 0.78, 0.012, { cast: false });
    // Two velvet steps: large bars in front, small ones behind
    batch.box(lib.flat(0x5a0f1e, 0.95), 0, 0.79, 0.12, w - 0.3, 0.1, 0.5);
    for (let i = 0; i < 13; i++) prizeBar(lib, batch, (i - 6) * 0.35, 0.775, 0.66, true, 0.22);
    for (let r = 0; r < 2; r++) for (let i = 0; i < 17; i++) prizeBar(lib, batch, (i - 8) * 0.27, 0.865, 0.24 - r * 0.2, false, 0.22);
    // Back wall: shelves of boxed prizes and a small safe
    batch.box(wood, 0, 1.5, -d / 2 - 1.35, w, 3, 0.2);
    for (let l = 0; l < 3; l++) {
      batch.box(gold, 0, 1.15 + l * 0.55, -d / 2 - 1.12, w - 0.2, 0.03, 0.34);
      batch.box(lib.emissive(0xffcf8a, 1.5), 0, 1.13 + l * 0.55, -d / 2 - 0.97, w - 0.24, 0.014, 0.014, { cast: false });
      for (let i = 0; i < 11; i++) parts.box([0x8a1830, 0x1d3f7a, 0xe8dcc0, 0x2f6b4a, 0xc99a3a][(i * 3 + l) % 5], (i - 5) * 0.44, 1.28 + l * 0.55, -d / 2 - 1.14, 0.3, 0.16 + ((i + l) % 3) * 0.06, 0.22);
    }
    // Lit name over the counter
    for (const s of [-1, 1]) batch.cyl(gold, s * (w / 2 - 0.3), 1.75, -d / 2 + 0.1, 0.035, 0.035, 3.5 - h + 1.0, 12);
    batch.box(lib.flat(0x1c0a0c, 0.4), 0, 2.85, -d / 2 + 0.1, w, 0.72, 0.16);
    const sign = lib.sign('景品交換所', { width: w - 0.16, height: 0.6, background: '#2a0810', color: '#ffe9b8', glow: '#ffae3c', border: '#ffd06a', emissive: 0.6 });
    for (const s of [-1, 1]) batch.add(sign, new THREE.PlaneGeometry(w - 0.16, 0.6), 0, 2.85, -d / 2 + 0.1 + s * 0.084, { ry: s > 0 ? 0 : Math.PI, keepUv: true, cast: false });
  });
}

/** Where the counter's live parts sit, in its own frame: local +Z faces the guest. */
const COUNTER = { x: -0.34, hopper: { y: 0.94, z: 0.31, w: 1.16, d: 0.6 }, panel: { y: 1.465, z: -0.05, w: 1.04, h: 0.455 }, slot: { x: 0.56, y: 0.735, z: 0.678 } } as const;

/** Jet counter: a stainless cabinet with a tilted funnel on its deck, an emerald display behind it and a table for the empties. */
function buildMedalCounter(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, p: InteriorPropSpec): void {
  const { x: d, y: h, z: w } = p.size;
  fixture(batch, parts, p.pos.x, p.pos.y - h / 2, p.pos.z, -Math.PI / 2, () => {
    const steel = lib.brushedSteel();
    const chrome = lib.plate();
    const dark = lib.flat(0x12161b, 0.4, 0.25);
    const emerald = lib.emissive(0x24f29a, 1.7);
    const { x, hopper, panel, slot } = COUNTER;
    const bw = 1.72;
    const back = -d / 2;
    batch.box(dark, x, 0.05, 0, bw - 0.08, 0.1, d - 0.16);
    // One folded sheet: kick plate, door, sloping deck, tower
    batch.add(steel, sideProfile([[back, 0.1], [0.626, 0.1], [0.656, 0.13], [0.656, 0.82], [0.616, 0.86], [-0.074, 0.955], [-0.074, h - 0.1], [-0.12, h - 0.03], [back, h - 0.03]], x, bw, 0.014), 0, 0, 0);
    for (const s of [-1, 1]) {
      batch.box(chrome, x + s * (bw / 2 - 0.02), 0.48, 0.676, 0.026, 0.7, 0.012);
      batch.box(emerald, x + s * (bw / 2 - 0.058), 0.48, 0.68, 0.012, 0.66, 0.008, { cast: false });
    }
    // Service door: seam, handle, vents
    batch.box(dark, x - 0.16, 0.42, 0.6715, 0.9, 0.5, 0.004);
    batch.box(steel, x - 0.16, 0.42, 0.674, 0.888, 0.488, 0.006);
    batch.box(chrome, x + 0.2, 0.42, 0.69, 0.022, 0.16, 0.022);
    for (let i = 0; i < 5; i++) batch.box(dark, x - 0.34, 0.27 + i * 0.03, 0.678, 0.38, 0.011, 0.002, { cast: false });

    // Hopper: an open funnel of steel leaning towards the guest over the jet rollers
    const funnel = new PartBuilder();
    const { w: fw, d: fd } = hopper;
    mouldedShell(funnel, 0xffffff, [
      [[fw * 0.5, fd * 0.42, -0.06, 0.03], [fw * 0.52, fd * 0.45, 0, 0.035], [fw, fd, 0.19, 0.05]],
      [[fw, fd, 0.19, 0.05], [fw + 0.022, fd + 0.022, 0.192, 0.06], [fw + 0.026, fd + 0.026, 0.204, 0.06], [fw + 0.012, fd + 0.012, 0.211, 0.055], [fw - 0.012, fd - 0.012, 0.204, 0.05]],
      [[fw - 0.012, fd - 0.012, 0.204, 0.05], [fw * 0.5, fd * 0.42, 0.018, 0.03]]
    ]);
    const cone = funnel.build();
    // The sheet around it carries no vertex colours, and merged parts must agree
    cone.deleteAttribute('color');
    batch.add(steel, cone, x, hopper.y, hopper.z, { rx: 0.2 });
    batch.box(dark, x, hopper.y + 0.02, hopper.z, fw * 0.5, 0.012, fd * 0.42, { rx: 0.2 });
    for (let i = 0; i < 7; i++) batch.cyl(chrome, x + (i - 3) * 0.082, hopper.y + 0.034, hopper.z, 0.011, 0.011, fd * 0.4, 12, { rx: Math.PI / 2 + 0.2 });

    // Tower: framed display, start key, sign across the top
    batch.box(dark, x, panel.y, -0.058, panel.w + 0.08, panel.h + 0.07, 0.02);
    for (const s of [-1, 1]) batch.box(chrome, x, panel.y + s * (panel.h / 2 + 0.04), -0.05, panel.w + 0.09, 0.012, 0.022);
    batch.box(chrome, x, h + 0.085, -0.34, bw, 0.22, 0.36);
    batch.box(emerald, x, h - 0.028, -0.154, bw - 0.08, 0.012, 0.012, { cast: false });
    const sign = lib.sign('メダル計数機', { width: bw - 0.06, height: 0.19, background: '#0b1512', color: '#e9fff5', glow: '#2dffa0', emissive: 0.34 });
    batch.add(sign, new THREE.PlaneGeometry(bw - 0.06, 0.19), x, h + 0.085, -0.156, { keepUv: true, cast: false });

    // Receipt printer in the front sheet
    batch.box(dark, x + slot.x, slot.y, slot.z - 0.004, 0.34, 0.15, 0.014);
    batch.box(chrome, x + slot.x, slot.y + 0.012, slot.z + 0.004, 0.26, 0.022, 0.012);
    batch.box(lib.flat(0x000000, 0.9), x + slot.x, slot.y + 0.012, slot.z + 0.011, 0.22, 0.007, 0.002, { cast: false });
    batch.box(emerald, x + slot.x + 0.142, slot.y + 0.012, slot.z + 0.006, 0.012, 0.012, 0.008, { cast: false });
    cabinetLabel(lib, batch, 'レシート', x + slot.x, slot.y - 0.04, slot.z + 0.0045, 0.2, 0.036, '#7dffc4');

    // Side table with a stack of empty boxes waiting to go back to the floor
    const tx = x + bw / 2 + 0.42;
    batch.box(steel, tx, 0.72, 0.04, 0.78, 0.035, 1.1);
    batch.box(steel, tx, 0.2, 0.04, 0.72, 0.025, 1.0);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) batch.cyl(chrome, tx + sx * 0.35, 0.36, 0.04 + sz * 0.5, 0.017, 0.017, 0.72, 12);
    const red = lib.dolubakoPlastic();
    for (let i = 0; i < 3; i++) batch.add(red, dolubakoShell(0.5, 0.15, 0.3), tx, 0.74 + i * 0.052, 0.28, { ry: (i - 1) * 0.035 });
    batch.add(red, dolubakoShell(0.5, 0.15, 0.3), tx, 0.215, 0.1, { ry: 0.05 });
  });
}

/** What moves on the medal counter: the running count, medals draining through the funnel, a receipt curling out. */
class MedalCounterRig {
  readonly group = new THREE.Group();
  private readonly panel: ReturnType<MaterialLibrary['counterPanel']>;
  private readonly pour = new THREE.Group();
  private readonly paper: THREE.Mesh;
  private readonly seen = new Set<string>();
  private started = false;
  private total = 0;
  /** Seconds since the last box was tipped in. */
  private since = Infinity;

  constructor(lib: MaterialLibrary) {
    const spec = CASINO_LAYOUT.enterableBuildings.flatMap((b) => b.interiorProps).find((p) => p.kind === 'medal_counter');
    this.group.visible = spec !== undefined;
    this.group.position.set(spec?.pos.x ?? 0, 0, spec?.pos.z ?? 0);
    this.group.rotation.y = -Math.PI / 2;
    const { x, panel, hopper, slot } = COUNTER;
    this.panel = lib.counterPanel();
    const face = new THREE.Mesh(new THREE.PlaneGeometry(panel.w, panel.h), this.panel.mat);
    face.position.set(x, panel.y, panel.z + 0.007);
    const { mat, glint } = medalMaterials(lib);
    const heap = medalHeap(0.82, 0.42, 0.1, 210);
    this.pour.add(new THREE.Mesh(heap.heap, mat), new THREE.Points(heap.glints, glint));
    this.pour.position.set(x, hopper.y + 0.1, hopper.z);
    this.pour.rotation.x = 0.2;
    // Paper leaves the slot level and droops under its own weight
    const strip = new THREE.PlaneGeometry(0.17, 0.2, 1, 12);
    const pos = strip.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const k = clamp01((0.1 - pos.getY(i)) / 0.2);
      pos.setXYZ(i, pos.getX(i), -0.16 * k ** 1.7, 0.07 * Math.sin(k * 1.9));
    }
    strip.computeVertexNormals();
    this.paper = new THREE.Mesh(strip, lib.material('counter-receipt', () => {
      const m = lib.canvas('counter-receipt', 256, 300, (ctx, w, h) => {
        ctx.fillStyle = '#fbfaf4';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#1b1d22';
        ctx.textAlign = 'center';
        ctx.font = '800 30px "Hiragino Sans", sans-serif';
        ctx.fillText('GOLDEN PALM', w / 2, 52);
        for (let i = 0; i < 5; i++) ctx.fillRect(34, 84 + i * 24, i % 2 ? 120 : 186, 6);
        for (let i = 0, bx = 36; bx < w - 40; i++) {
          const bar = 2 + ((i * 7) % 5);
          ctx.fillRect(bx, 222, bar, 48);
          bx += bar + 3 + ((i * 3) % 4);
        }
      }).clone();
      m.side = THREE.DoubleSide;
      return m;
    }));
    this.paper.position.set(x + slot.x, slot.y + 0.012, slot.z + 0.012);
    this.pour.visible = this.paper.visible = false;
    this.group.add(face, this.pour, this.paper);
  }

  update(s: GameSnapshot, dt: number): void {
    const receipts = s.player.jugglerReceipts ?? [];
    const fresh = receipts.filter((r) => !this.seen.has(r.id));
    for (const r of fresh) this.seen.add(r.id);
    // Receipts already in the pocket when the hall loads were counted some other day
    if (fresh.length > 0 && this.started) {
      this.total = fresh.reduce((sum, r) => sum + r.medals, 0);
      this.since = 0;
    }
    this.started = true;
    this.since += dt;
    const run = clamp01(this.since / 2.2);
    const busy = run < 1;
    this.panel.show(this.total * (1 - (1 - run) ** 1.6), !busy && this.since < 9);
    this.pour.visible = busy;
    this.pour.scale.set(1 - run * 0.5, Math.max(0.05, 1 - run), 1 - run * 0.5);
    this.pour.position.y = COUNTER.hopper.y + 0.1 - run * 0.07;
    const out = clamp01((this.since - 1.9) / 0.5);
    this.paper.visible = out > 0 && this.since < 9;
    this.paper.scale.set(1, Math.max(0.02, out), Math.max(0.02, out));
  }
}

/** IC card settlement machine: a white parlour kiosk with a lit screen. Local +Z faces the guest. */
function buildSettlementKiosk(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, p: InteriorPropSpec): void {
  const { x: d, y: h, z: w } = p.size;
  fixture(batch, parts, p.pos.x, p.pos.y - h / 2, p.pos.z, -Math.PI / 2, () => {
    const shell = lib.lacquer(0xe6e9ee);
    const navy = lib.flat(0x10203c, 0.35, 0.2);
    batch.box(navy, 0, 0.06, 0, w - 0.06, 0.12, d - 0.04);
    batch.add(shell, sideProfile([[-d / 2, 0.1], [d / 2, 0.1], [d / 2, 0.86], [d / 2 - 0.24, 1.0], [d / 2 - 0.42, 1.78], [d / 2 - 0.12, 1.84], [d / 2 - 0.12, h], [-d / 2, h]], 0, w, 0.02), 0, 0, 0);
    for (const s of [-1, 1]) batch.box(lib.neon(0x2fb4ff, 2.6, 2.6), s * (w / 2 - 0.035), 0.5, d / 2 + 0.022, 0.02, 0.66, 0.012, { cast: false });
    const head = lib.sign('精算機', { width: w - 0.14, height: 0.24, background: '#0a2a6a', color: '#ffffff', glow: '#5ac8ff', emissive: 0.45 });
    batch.add(head, new THREE.PlaneGeometry(w - 0.14, 0.23), 0, 1.972, d / 2 - 0.094, { keepUv: true, cast: false });
    const screen = lib.canvas('settlement-screen', 1024, 560, (ctx, cw, ch) => {
      const g = ctx.createLinearGradient(0, 0, 0, ch);
      g.addColorStop(0, '#e8f6ff');
      g.addColorStop(1, '#9ad4ff');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, cw, ch);
      ctx.fillStyle = '#0a3a8a';
      ctx.fillRect(0, 0, cw, 104);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '900 58px "Hiragino Sans", sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.fillText('ICカード精算', cw / 2, 56);
      ctx.fillStyle = '#0a2a5a';
      ctx.font = '800 52px "Hiragino Sans", sans-serif';
      ctx.fillText('カードを入れてください', cw / 2, 196);
      // Card sliding into its slot
      ctx.fillStyle = '#1f63d8';
      ctx.beginPath();
      ctx.roundRect(cw / 2 - 130, 262, 260, 160, 18);
      ctx.fill();
      ctx.fillStyle = '#ffd257';
      ctx.fillRect(cw / 2 - 98, 306, 56, 44);
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 44px Arial, sans-serif';
      ctx.fillText('IC', cw / 2 + 66, 384);
      ctx.fillStyle = '#e0303e';
      ctx.beginPath();
      ctx.moveTo(cw / 2 - 52, 450);
      ctx.lineTo(cw / 2 + 52, 450);
      ctx.lineTo(cw / 2, 520);
      ctx.fill();
    }, 0.42);
    const lean = -Math.atan2(0.18, 0.78);
    batch.box(navy, 0, 1.4, d / 2 - 0.316, w - 0.24, 0.72, 0.03, { rx: lean });
    batch.add(screen, new THREE.PlaneGeometry(w - 0.34, 0.62), 0, 1.402, d / 2 - 0.298, { rx: lean, keepUv: true, cast: false });
    // Card slot, note tray and keypad on the sloping desk
    const desk = -Math.atan2(0.24, 0.14);
    batch.box(navy, -0.42, 0.95, d / 2 - 0.1, 0.36, 0.13, 0.02, { rx: desk });
    batch.box(lib.emissive(0x35e0ff, 2), -0.42, 0.96, d / 2 - 0.092, 0.26, 0.014, 0.02, { rx: desk, cast: false });
    for (let r = 0; r < 2; r++) for (let k = 0; k < 4; k++) batch.box(lib.flat(0x3a4a66, 0.4), 0.28 + k * 0.1, 0.915 + r * 0.05, d / 2 - 0.085 - r * 0.085, 0.07, 0.02, 0.05);
    batch.box(navy, 0, 0.66, d / 2 + 0.018, 0.86, 0.16, 0.02);
    batch.box(lib.emissive(0x8affc0, 1.6), 0, 0.72, d / 2 + 0.028, 0.7, 0.014, 0.012, { cast: false });
    cabinetLabel(lib, batch, '紙幣', 0, 0.53, d / 2 + 0.024, 0.3, 0.07, '#8affc0');
  });
}

/** Cocktail bar with a mirrored, underlit back shelf. Local +Z faces the guests. */
function buildBar(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, x: number, bottom: number, z: number, w: number, h: number, d: number, yaw: number, shelfGap: number): void {
  fixture(batch, parts, x, bottom, z, yaw, () => {
    batch.box(lib.surface('wood', 0x4b2c20, 0.5), 0, (h - 0.08) / 2, 0, w - 0.2, h - 0.08, d - 0.24);
    batch.box(lib.surface('marble', 0x2a2026, 0.2), 0, h - 0.04, 0, w, 0.08, d);
    batch.box(lib.gold(), 0, 0.2, d / 2 + 0.06, w - 0.3, 0.05, 0.05);
    batch.box(lib.emissive(0xff9a3c, 2.2), 0, h - 0.12, d / 2 - 0.08, w - 0.3, 0.03, 0.05, { cast: false });
    const panels = Math.max(2, Math.round(w / 1.2));
    for (let i = 0; i < panels; i++) batch.box(lib.gold(), (i - (panels - 1) / 2) * (w / panels), h * 0.5, d / 2 - 0.11, (w / panels) * 0.72, h * 0.5, 0.02, { cast: false });
    // Taps, glasses, a shaker and napkins
    parts.cyl(0xd8a13a, -w * 0.22, h + 0.18, -0.05, 0.05, 0.07, 0.36, 12);
    for (const s of [-1, 0, 1]) parts.box([0xc9152c, 0xf3ead2, 0x1f9c62][s + 1], -w * 0.22 + s * 0.09, h + 0.42, -0.02, 0.035, 0.16, 0.04);
    for (let i = 0; i < Math.round(w * 1.1); i++) {
      const gx = -w * 0.42 + i * 0.9;
      if (Math.abs(gx + w * 0.22) < 0.3 || gx > w * 0.45) continue;
      parts.cyl([0xff9a3c, 0xd8f4ff, 0xff5a8a, 0x8affc0][i % 4], gx, h + 0.07, 0.12 * ((i % 3) - 1), 0.04, 0.03, 0.13, 10);
    }
    // Back shelves
    const bz = -d / 2 - shelfGap + 0.26;
    batch.box(lib.surface('wood', 0x3a2018, 0.5), 0, 1.35, bz - 0.1, w * 0.94, 2.7, 0.12);
    batch.box(lib.flat(0x9fb4c4, 0.06, 0.95), 0, 1.75, bz - 0.03, w * 0.86, 1.5, 0.02, { cast: false });
    const bottles = [0x2f8f5a, 0xb8641e, 0xe8d8a8, 0x7a1f3a, 0x2f6fd0, 0xd8a13a, 0x8fd0d8];
    for (let l = 0; l < 3; l++) {
      parts.box(0x5a3322, 0, 1.0 + l * 0.52, bz + 0.1, w * 0.9, 0.04, 0.26);
      batch.box(lib.emissive(l === 1 ? 0xff5a9a : 0xffb45a, 1.8), 0, 1.03 + l * 0.52, bz + 0.0, w * 0.88, 0.02, 0.03, { cast: false });
      const n = Math.round(w * 4.4);
      for (let i = 0; i < n; i++) {
        if ((i * 7 + l * 5) % 9 === 0) continue;
        const bx = ((i + 0.5) / n - 0.5) * w * 0.86;
        const bh = 0.2 + ((i * 5 + l) % 4) * 0.03;
        parts.cyl(bottles[(i * 3 + l) % 7], bx, 1.02 + l * 0.52 + bh / 2, bz + 0.11, 0.04, 0.042, bh, 8);
        parts.cyl(bottles[(i * 3 + l) % 7], bx, 1.02 + l * 0.52 + bh + 0.05, bz + 0.11, 0.014, 0.022, 0.1, 6);
      }
    }
    const stools = Math.max(2, Math.round(w / 1.7));
    for (let i = 0; i < stools; i++) stool(parts, (i - (stools - 1) / 2) * (w / stools), d / 2 + 0.55, 0x8c1626, 0.74);
  });
}

/** Everything on the gaming floor that is not one of the layout's props, plus the night outside its glass. */
function buildCasinoHall(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, b: EnterableBuildingSpec, rnd: Rng): THREE.Group {
  const { minX, maxX, minZ, maxZ } = b.bounds;
  const H = b.height;
  const gold = lib.gold();
  const cream = lib.surface('marble', 0xf0e0c4, 0.35);
  const chase = chaseMaterials(lib);
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;

  // Forecourt and a neon skyline seen through the south glazing
  batch.ground(lib.surface('pavers', 0x8a6a5a, 0.9), -80, 80, maxZ, 60, WALK_Y - 0.01);
  batch.ground(lib.surface('pavers', 0x8a6a5a, 0.9), -80, 80, -60, minZ, WALK_Y - 0.01);
  for (const s of [-1, 1]) batch.ground(lib.surface('pavers', 0x8a6a5a, 0.9), s < 0 ? -80 : maxX, s < 0 ? minX : 80, minZ, maxZ, WALK_Y - 0.01);
  const skyline = lib.canvas('casino-skyline', 2048, 384, (ctx, w, h, r) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#0a0c26');
    g.addColorStop(1, '#5a2456');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 46 + r() * 50) {
      const bw = 44 + r() * 60;
      const bh = 70 + r() * 210;
      ctx.fillStyle = '#120c20';
      ctx.fillRect(x, h - bh, bw, bh);
      for (let y = h - bh + 12; y < h - 30; y += 15) for (let k = x + 7; k < x + bw - 10; k += 13) if (r() > 0.45) {
        ctx.fillStyle = ['#ffcf7a', '#ffb45a', '#9fd0ff', '#ff8ac0'][Math.floor(r() * 4)];
        ctx.fillRect(k, y, 6, 8);
      }
      if (r() > 0.55) {
        ctx.fillStyle = ['#ff2f7a', '#22e0ff', '#ffae2a'][Math.floor(r() * 3)];
        ctx.fillRect(x, h - bh, bw, 5);
      }
    }
  }, 0.75);
  batch.add(skyline, new THREE.PlaneGeometry(120, 22), 0, 10, 44, { ry: Math.PI, keepUv: true, cast: false, receive: false });

  // Marble border, then wall-to-wall carpet
  batch.ground(lib.overlay(lib.surface('marble', 0x4a2a2c, 0.25), 2), minX, maxX, minZ, maxZ, WALK_Y + 0.012);
  batch.ground(lib.overlay(lib.casinoCarpet(), 3), minX + 1.6, maxX - 1.6, minZ + 1.4, maxZ - 3.4, WALK_Y + 0.02);
  for (const x of [minX + 1.6, maxX - 1.6]) batch.ground(lib.overlay(gold, 4), x - 0.08, x + 0.08, minZ + 1.4, maxZ - 3.4, WALK_Y + 0.024);
  for (const z of [minZ + 1.4, maxZ - 3.4]) batch.ground(lib.overlay(gold, 4), minX + 1.6, maxX - 1.6, z - 0.08, z + 0.08, WALK_Y + 0.024);
  // Red carpet from the doors
  batch.ground(lib.overlay(lib.flat(0x9a1426, 1), 5), -1.6, 1.6, maxZ - 3.4, maxZ + 5, WALK_Y + 0.028);

  for (const w of b.walls) buildWall(lib, batch, b, w);
  for (const p of b.interiorProps) {
    if (p.kind === 'pillar') flutedColumn(lib, batch, p);
    else if (p.kind !== 'rug') buildProp(lib, batch, parts, b, p, rnd);
  }

  // Wainscot, damask panels, sconces and a cove on the three solid walls
  const walls: Array<[number, number, number, number]> = [
    [cx, minZ + 0.31, 0, maxX - minX - 0.6],
    [minX + 0.31, cz, Math.PI / 2, maxZ - minZ - 0.6],
    [maxX - 0.31, cz, -Math.PI / 2, maxZ - minZ - 0.6]
  ];
  const damask = lib.surface('stucco', 0x6a1628, 0.85);
  for (const [x, z, yaw, len] of walls) fixture(batch, parts, x, 0, z, yaw, () => {
    batch.box(lib.surface('wood', 0x4a2418, 0.5), 0, 0.62, 0.05, len, 1.12, 0.1);
    batch.box(gold, 0, 1.22, 0.07, len, 0.08, 0.14);
    batch.box(gold, 0, H - 1.0, 0.09, len, 0.12, 0.2);
    batch.box(lib.emissive(0xffb04a, 2.4), 0, H - 0.9, 0.12, len, 0.05, 0.05, { cast: false });
    const n = Math.round(len / 4);
    for (let i = 0; i < n; i++) {
      const px = ((i + 0.5) / n - 0.5) * len;
      batch.box(damask, px, 3.4, 0.03, len / n - 0.7, 3.7, 0.05, { cast: false });
      for (const s of [-1, 1]) batch.box(gold, px + s * (len / n - 0.7) * 0.5, 3.4, 0.05, 0.05, 3.8, 0.05, { cast: false });
      const sx = px + len / n / 2;
      if (i === n - 1) continue;
      batch.cyl(gold, sx, 2.5, 0.16, 0.05, 0.09, 0.34, 10);
      batch.cyl(lib.emissive(0xffd08a, 2.4), sx, 2.84, 0.16, 0.13, 0.07, 0.3, 14, { cast: false });
    }
  });

  // Lobby arch between the front columns: the first thing you see
  batch.at(0, 0, 11, 0, () => {
    for (const s of [-1, 1]) for (const k of [3.2, 7.6]) batch.cyl(gold, s * k, (6.2 + H) / 2, 0, 0.035, 0.035, H - 6.2, 8, { cast: false });
    batch.box(lib.flat(0x24080f, 0.5, 0.2), 0, 5.45, 0, 17, 1.5, 0.5);
    for (const y of [4.66, 6.24]) batch.box(gold, 0, y, 0, 17.2, 0.1, 0.62);
    for (const s of [-1, 1]) {
      batch.add(lib.sign('GOLDEN PALM CASINO', { ...ENTERABLE_SIGNS.casino_hall, emissive: 1.7, width: 12.4, height: 1.2 }), new THREE.PlaneGeometry(12.4, 1.2), 0, 5.45, s * 0.27, { ry: s > 0 ? 0 : Math.PI, keepUv: true, cast: false });
      bulbFrame(batch, chase, 0, 5.45, s * 0.3, 16.6, 1.32, 0.42, 0.055);
    }
    batch.box(lib.neon(0xff2f7a, 3.2, 3.2), 0, 4.55, 0.28, 16.8, 0.06, 0.06, { cast: false });
  });
  for (const s of [-1, 1]) neonPalm(lib, batch, s * 7.4, 0.1, 17.4, 0.8);

  // Exit boxes over the doorway, readable from the floor
  for (const [x, text] of [[-2.4, 'EXIT 街へ'], [2.4, 'EXIT 家へ']] as const) {
    batch.box(lib.flat(0x101a14, 0.5), x, 4.5, maxZ - 0.42, 2.3, 0.62, 0.16);
    batch.add(lib.sign(text, { width: 2.2, height: 0.54, background: '#04301c', color: '#eafff2', glow: '#2fff8a', border: '#6affb0', emissive: 1.5 }), new THREE.PlaneGeometry(2.2, 0.54), x, 4.5, maxZ - 0.51, { ry: Math.PI, keepUv: true, cast: false });
  }
  batch.box(gold, 0, 5.3, maxZ, 8.6, 0.3, 0.7);
  batch.box(lib.flat(0x24080f, 0.5, 0.2), 0, 6.2, maxZ, 8.2, 1.6, 0.5);

  // Velvet ropes lead in from the doors
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) {
    const z = 19.2 - i * 1.7;
    parts.cyl(0xd8a13a, s * 4.6, 0.52, z, 0.03, 0.03, 0.95, 8);
    parts.cyl(0xd8a13a, s * 4.6, 0.08, z, 0.16, 0.19, 0.06, 14);
    parts.sphere(0xe8b95a, s * 4.6, 1.02, z, 0.06);
    if (i < 2) for (let k = 0; k < 6; k++) parts.sphere(0x9a1426, s * 4.6, 0.88 - Math.sin(((k + 0.5) / 6) * Math.PI) * 0.2, z - ((k + 0.5) / 6) * 1.7, 0.05, 1, 1, 3, 6);
  }
  for (const [x, z] of [[-26.4, 20], [26.4, 20], [-26.4, -18.2], [26.4, -18.2], [-4.6, -18.6], [14.6, -18.2]]) pottedPlant(parts, x, z, 1.5, 0xc9983a);
  // Lounge booth and cashier's cage fill the empty corners
  for (const s of [-1, 1]) {
    parts.box(0x7a1626, s * 17.2, 0.36, 17.6, 1.0, 0.5, 4.2);
    parts.box(0x7a1626, s * 17.75, 0.85, 17.6, 0.3, 0.9, 4.2);
    parts.cyl(0x2a1a16, s * 15.6, 0.45, 17.6, 0.5, 0.08, 0.05, 20);
    parts.cyl(0xd8a13a, s * 15.6, 0.25, 17.6, 0.05, 0.2, 0.42, 10);
  }

  // Coffered ceiling and chandeliers. It casts no shadow, so the key light can model the room from above.
  const roof = new THREE.Group();
  roof.name = 'roof:casino_hall';
  const rb = new GeometryBatch();
  const ceiling = new THREE.PlaneGeometry(maxX - minX, maxZ - minZ);
  ceiling.rotateX(Math.PI / 2);
  rb.add(lib.material('casino-ceiling', () => new THREE.MeshStandardMaterial({ color: 0x4a1a24, emissive: 0x5a1a1c, emissiveIntensity: 0.5, roughness: 0.9 })), ceiling, cx, H, cz, { cast: false });
  for (let i = 0; i <= 11; i++) rb.box(gold, minX + 1 + (i / 11) * (maxX - minX - 2), H - 0.12, cz, 0.18, 0.24, maxZ - minZ, { cast: false });
  for (let i = 0; i <= 8; i++) rb.box(gold, cx, H - 0.12, minZ + 1 + (i / 8) * (maxZ - minZ - 2), maxX - minX, 0.24, 0.18, { cast: false });
  for (let i = 0; i < 11; i++) for (let k = 0; k < 8; k++) rb.cyl(lib.emissive(0xffd8a0, 2.2), minX + 1 + ((i + 0.5) / 11) * (maxX - minX - 2), H - 0.03, minZ + 1 + ((k + 0.5) / 8) * (maxZ - minZ - 2), 0.14, 0.14, 0.03, 12, { cast: false });
  for (const [x, z, s] of [[0, 4.6, 1.35], [-6.5, -4.4, 0.8], [6.5, -4.4, 0.8], [18.4, -8, 1.1], [0, -11, 0.9], [-15.6, 5.2, 0.8], [18.6, 6.4, 0.8], [0, 17.4, 0.9]] as const) chandelier(lib, rb, x, H, z, s);
  rb.build(roof);
  return roof;
}

function flutedColumn(lib: MaterialLibrary, batch: GeometryBatch, p: InteriorPropSpec): void {
  const { x, z } = p.pos;
  const h = p.size.y;
  const w = p.size.x;
  const marble = lib.surface('marble', 0xe8c27a, 0.28, 0.25);
  const gold = lib.gold();
  // Star-section shaft reads as fluting under a raking light
  const shape = new THREE.Shape();
  const n = 40;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const r = w * (i % 2 ? 0.355 : 0.405);
    if (i) shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    else shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const shaft = new THREE.ExtrudeGeometry(shape, { depth: h - 1.1, bevelEnabled: false });
  shaft.rotateX(-Math.PI / 2);
  batch.add(marble, shaft, x, 0.55, z);
  batch.box(lib.surface('marble', 0x3a1420, 0.3), x, 0.2, z, w, 0.4, w);
  batch.cyl(gold, x, 0.48, z, w * 0.44, w * 0.5, 0.18, 24);
  batch.cyl(gold, x, h - 0.72, z, w * 0.56, w * 0.42, 0.36, 24);
  batch.box(gold, x, h - 0.4, z, w * 1.1, 0.28, w * 1.1);
  batch.add(lib.emissive(0xffb04a, 2.4), new THREE.TorusGeometry(w * 0.46, 0.03, 8, 30), x, h - 0.95, z, { rx: Math.PI / 2, cast: false });
}

function chandelier(lib: MaterialLibrary, batch: GeometryBatch, x: number, y: number, z: number, s: number): void {
  const gold = lib.gold();
  const glow = lib.emissive(0xffdfa0, 3);
  const crystal = lib.material('crystal', () => new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffd9a0, emissiveIntensity: 0.9, roughness: 0.05, metalness: 0.2, flatShading: true }));
  batch.cyl(gold, x, y - 0.35 * s, z, 0.03, 0.03, 0.7 * s, 8, { cast: false });
  for (const [r, dy, n] of [[1.25, -1.05, 14], [0.85, -0.75, 10], [0.45, -0.5, 6]] as const) {
    batch.add(gold, new THREE.TorusGeometry(r * s, 0.035 * s, 8, 36), x, y + dy * s, z, { rx: Math.PI / 2, cast: false });
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const px = x + Math.cos(a) * r * s;
      const pz = z + Math.sin(a) * r * s;
      batch.add(glow, new THREE.SphereGeometry(0.07 * s, 8, 6), px, y + (dy + 0.1) * s, pz, { cast: false });
      batch.add(crystal, new THREE.OctahedronGeometry(0.075 * s), px, y + (dy - 0.14) * s, pz, { cast: false });
      batch.add(crystal, new THREE.OctahedronGeometry(0.05 * s), px, y + (dy - 0.27) * s, pz, { cast: false });
    }
  }
  batch.add(crystal, new THREE.OctahedronGeometry(0.2 * s), x, y - 1.4 * s, z, { cast: false });
}

function drawHeistPlan(ctx: CanvasRenderingContext2D, w: number, h: number, rnd: Rng): void {
  ctx.fillStyle = '#b68652';
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 3800; i++) {
    ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,226,170,0.16)' : 'rgba(70,40,14,0.2)';
    ctx.fillRect(rnd() * w, rnd() * h, 3, 2);
  }
  // Blueprint of the bank
  ctx.fillStyle = '#1f4e79';
  ctx.fillRect(220, 40, 330, 256);
  ctx.strokeStyle = '#d7ecff';
  ctx.lineWidth = 4;
  ctx.strokeRect(250, 66, 270, 200);
  ctx.strokeRect(326, 76, 118, 74);
  ctx.beginPath();
  ctx.moveTo(250, 176);
  ctx.lineTo(360, 176);
  ctx.moveTo(410, 176);
  ctx.lineTo(520, 176);
  ctx.stroke();
  ctx.fillStyle = '#d7ecff';
  ctx.textAlign = 'center';
  ctx.font = '700 25px "Hiragino Sans", sans-serif';
  ctx.fillText('大金庫', 385, 122);
  ctx.fillText('ロビー', 385, 228);
  // Photos and notes
  const cards: Array<[number, number, number, string, string]> = [
    [34, 34, -0.06, '宝石店', '#d4a028'],
    [44, 208, 0.05, '質屋', '#f59e0b'],
    [596, 36, 0.05, '美術館', '#9b2c2c'],
    [608, 210, -0.05, '故買屋 $', '#2f855a']
  ];
  for (const [x, y, r, label, tone] of cards) {
    ctx.save();
    ctx.translate(x + 62, y + 66);
    ctx.rotate(r);
    ctx.fillStyle = '#fff9ea';
    ctx.fillRect(-62, -66, 124, 132);
    ctx.fillStyle = tone;
    ctx.fillRect(-52, -56, 104, 80);
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fillRect(-36, -24, 72, 48);
    ctx.fillStyle = '#33261a';
    ctx.font = '800 22px "Hiragino Sans", sans-serif';
    ctx.fillText(label, 0, 52);
    ctx.restore();
  }
  ctx.strokeStyle = '#e63b2e';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(385, 112, 58, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#ffe98a';
  ctx.fillRect(248, 312, 280, 54);
  ctx.fillStyle = '#33261a';
  ctx.font = '700 24px "Hiragino Sans", sans-serif';
  ctx.fillText('盗む → 売る → 守る！', 388, 348);
}

const PAINTINGS: Array<[string, string, string]> = [
  ['#f7a54a', '#d8573e', '#2b4d73'],
  ['#8fd1c9', '#f4e3b2', '#1f6f78'],
  ['#2c2f52', '#e0567a', '#f5c84c'],
  ['#e9dcc3', '#8a5a3c', '#3d6b4f'],
  ['#4a90c4', '#f2f0e6', '#d7452f']
];

/** Abstract canvases, each in a gilt frame; local +Z faces the viewer. */
function framedPainting(lib: MaterialLibrary, batch: GeometryBatch, i: number, x: number, y: number, z: number, w: number, h: number, yaw: number): void {
  const art = lib.canvas(`painting:${i % 5}`, 320, 220, (ctx, cw, ch, rnd) => {
    const [a, b, c] = PAINTINGS[i % 5];
    const g = ctx.createLinearGradient(0, 0, 0, ch);
    g.addColorStop(0, a);
    g.addColorStop(1, b);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, cw, ch);
    ctx.fillStyle = c;
    if (i % 5 < 2) {
      ctx.fillRect(0, ch * 0.62, cw, ch * 0.38);
      ctx.fillStyle = '#fff3cf';
      ctx.beginPath();
      ctx.arc(cw * 0.66, ch * 0.42, 26, 0, Math.PI * 2);
      ctx.fill();
    } else for (let k = 0; k < 7; k++) {
      ctx.globalAlpha = 0.75;
      ctx.fillStyle = [a, b, c, '#ffffff'][Math.floor(rnd() * 4)];
      ctx.save();
      ctx.translate(rnd() * cw, rnd() * ch);
      ctx.rotate(rnd() * 3);
      ctx.fillRect(-20 - rnd() * 50, -10 - rnd() * 24, 60 + rnd() * 80, 24 + rnd() * 50);
      ctx.restore();
    }
    ctx.globalAlpha = 0.16;
    for (let k = 0; k < 260; k++) {
      ctx.fillStyle = rnd() > 0.5 ? '#ffffff' : '#000000';
      ctx.fillRect(rnd() * cw, rnd() * ch, 14, 1.4);
    }
    ctx.globalAlpha = 1;
  }, 0.18);
  batch.at(x, y, z, yaw, () => {
    batch.box(lib.flat(0xc79a3e, 0.35, 0.6), 0, 0, 0.03, w + 0.22, h + 0.22, 0.08);
    batch.add(art, new THREE.PlaneGeometry(w, h), 0, 0, 0.078, { keepUv: true, cast: false });
    batch.box(lib.flat(0x2a2d33, 0.5, 0.5), 0, h / 2 + 0.3, 0.2, w * 0.4, 0.05, 0.07);
    batch.box(lib.emissive(0xffe6b8, 2), 0, h / 2 + 0.27, 0.2, w * 0.36, 0.02, 0.05, { cast: false });
  });
}

function pottedPlant(parts: PartBuilder, x: number, z: number, s = 1, pot = 0xb5653a): void {
  parts.cyl(pot, x, WALK_Y + 0.3 * s, z, 0.36 * s, 0.26 * s, 0.6 * s, 14);
  for (let i = 0; i < 9; i++) {
    parts.box(0x4d8b45, x + Math.cos(i * 0.7) * 0.22 * s, WALK_Y + 1.05 * s, z + Math.sin(i * 0.7) * 0.22 * s, 0.09 * s, 1.15 * s, 0.18 * s, { rx: Math.sin(i * 0.7) * 0.45, rz: -Math.cos(i * 0.7) * 0.45, ry: i });
  }
}

/** Runner carpet with gold piping along Z. */
function carpet(lib: MaterialLibrary, batch: GeometryBatch, color: number, x: number, half: number, z0: number, z1: number): void {
  const y = WALK_Y + 0.018;
  batch.ground(lib.overlay(lib.flat(color, 1), 3), x - half, x + half, z0, z1, y);
  for (const s of [-1, 1]) batch.ground(lib.overlay(lib.gold(), 3), x + s * (half + 0.1) - 0.07, x + s * (half + 0.1) + 0.07, z0, z1, y);
}

/** Wall-mounted lettering; local +Z faces the room. */
function wallSign(lib: MaterialLibrary, batch: GeometryBatch, text: string, style: SignStyle, x: number, y: number, z: number, yaw: number): void {
  batch.add(lib.sign(text, style), new THREE.PlaneGeometry(style.width, style.height), x, y, z, { ry: yaw, keepUv: true, cast: false });
}

/** Traded-in gadgets on the pawnbroker's counter; the clerk reads them from -Z, buyers from +Z. */
function pawnSmalls(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, x: number, y: number, z: number): void {
  fixture(batch, parts, x, y, z, 0, () => {
    // Phones on wedge stands
    for (let i = 0; i < 3; i++) {
      const px = -0.5 + i * 0.16;
      parts.add(new RoundedBoxGeometry(0.078, 0.158, 0.009, 3, 0.004), [0x15181c, 0xd8c8b0, 0x2f4a6a][i], px, 0.1, 0.3, { rx: -0.35 });
      batch.add(lib.emissive([0x2b7fd0, 0xd0506b, 0x2fae8d][i], 0.7), new THREE.PlaneGeometry(0.07, 0.146), px, 0.1016, 0.3046, { rx: -0.35, cast: false });
      parts.box(0x3a4047, px, 0.03, 0.27, 0.06, 0.06, 0.05);
    }
    // Film camera
    parts.add(new RoundedBoxGeometry(0.15, 0.085, 0.045, 3, 0.01), 0x1b1d20, 0.06, 0.043, 0.3);
    parts.box(0xbfc6cc, 0.06, 0.091, 0.3, 0.148, 0.014, 0.043);
    parts.box(0xbfc6cc, 0.06, 0.106, 0.3, 0.05, 0.022, 0.04);
    for (const [r, l, c] of [[0.036, 0.03, 0x24272b], [0.032, 0.05, 0x3a3e43]]) parts.cyl(c, 0.06, 0.046, 0.32 + l / 2, r, r, l, 26, { rx: Math.PI / 2 });
    batch.cyl(lib.glass(0x6a4ac0, 0.7), 0.06, 0.046, 0.3708, 0.026, 0.026, 0.002, 24, { rx: Math.PI / 2, cast: false });
    // Headphones
    const band = new THREE.TorusGeometry(0.085, 0.009, 8, 28, Math.PI);
    parts.add(band, 0x22252a, 0.3, 0.085, 0.28);
    for (const s of [-1, 1]) {
      parts.cyl(0x2f343a, 0.3 + s * 0.085, 0.07, 0.28, 0.04, 0.04, 0.028, 22, { rz: Math.PI / 2 });
      parts.cyl(0x0f1113, 0.3 + s * 0.068, 0.07, 0.28, 0.037, 0.032, 0.014, 22, { rz: Math.PI / 2 });
    }
    // Watches on a velvet roll
    parts.cyl(0x5e1428, 0.02, 0.06, 0.02, 0.05, 0.05, 0.62, 20, { rz: Math.PI / 2 });
    for (let i = 0; i < 5; i++) {
      const wx = -0.22 + i * 0.12;
      const metal = i % 2 ? 0xe0b04a : 0xc9d0d6;
      parts.add(new THREE.TorusGeometry(0.053, 0.008, 6, 26), i === 2 ? 0x4a2c1a : metal, wx, 0.06, 0.02, { ry: Math.PI / 2 });
      parts.cyl(metal, wx, 0.108, 0.05, 0.02, 0.02, 0.008, 22, { rx: 0.55 });
      parts.cyl(i % 2 ? 0x16324a : 0xf4f1ea, wx, 0.1118, 0.0524, 0.0165, 0.0165, 0.002, 20, { rx: 0.55 });
    }
    cabinetLabel(lib, batch, '$480|$620|$350|$1,280|$240', -0.1, 0.02, 0.42, 1.0, 0.038, '#ffd257', -0.3);
  });
}

/** Velvet pad of rings with a price card, at the end of a showcase. */
function ringTray(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, x: number, y: number, z: number): void {
  fixture(batch, parts, x, y, z, 0, () => {
    parts.add(new RoundedBoxGeometry(0.22, 0.035, 0.62, 3, 0.01), 0x1d2230, 0, 0.018, 0);
    parts.box(0x3a1424, 0, 0.037, 0, 0.19, 0.006, 0.58);
    const gems = [0xe8f6ff, 0x3fd08a, 0xff4a6a, 0x5a8cff];
    for (let r = 0; r < 7; r++) for (let k = 0; k < 2; k++) {
      const px = -0.045 + k * 0.09;
      const pz = -0.24 + r * 0.08;
      parts.cyl(0x57203a, px, 0.043, pz, 0.014, 0.014, 0.008, 12);
      batch.add((r + k) % 3 ? lib.gold() : lib.plate(), new THREE.TorusGeometry(0.0125, 0.0022, 7, 20), px, 0.056, pz, { cast: false });
      batch.add(lib.glass(gems[(r * 2 + k) % 4], 0.85, 1.6), new THREE.OctahedronGeometry(0.0078), px, 0.0735, pz, { cast: false });
    }
    cabinetLabel(lib, batch, '$12,800', 0, 0.02, 0.316, 0.14, 0.028, '#f8d98a', -0.2);
  });
}

function dressInterior(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, b: EnterableBuildingSpec, rnd: Rng): void {
  switch (b.id) {
    case 'home_house':
      dressHome(lib, batch, parts);
      break;
    case 'girls_bar':
      dressVelvetPalm(lib, batch, parts, b);
      break;
    case 'corner_store': {
      // Wall of illuminated drink fridges along the north wall
      // (split around the service door at x = -102)
      for (const [i, x] of [-107.7, -105.6, -99.3, -97.2, -95.1].entries()) {
        drinkCooler(lib, batch, parts, x, b.bounds.minZ + 0.5, i);
      }
      wallSign(lib, batch, 'ICE COLD DRINKS', { width: 6, height: 0.6, background: '#1465a3', color: '#ffffff', emissive: 0.8 }, -97.2, 2.95, b.bounds.minZ + 0.28, 0);
      // Cigarette / lottery wall behind the clerk
      parts.box(0x2f5d4c, -90.45, 1.0, 52.5, 0.3, 1.9, 4.4);
      parts.box(0x2f5d4c, -90.45, 3.3, 52.5, 0.3, 0.5, 4.4);
      for (let r = 0; r < 4; r++) for (let k = 0; k < 16; k++) parts.box([0xe8e1d1, 0xd64c3c, 0x3f74b8, 0xe7b63d][Math.floor(rnd() * 4)], -90.64, 0.5 + r * 0.4, 50.55 + k * 0.26, 0.1, 0.28, 0.18);
      // Checkout, coffee corner and impulse buys
      posTerminal(lib, batch, parts, -95.42, 1.1, 52.35, Math.PI / 2);
      coffeeMachine(lib, batch, parts, -95.5, 1.1, 55.68, -Math.PI / 2);
      fixture(batch, parts, -96.0, 1.1, 53.3, -Math.PI / 2, () => {
        for (let l = 0; l < 2; l++) {
          parts.box(0xd8dee2, 0, 0.012 + l * 0.13, -l * 0.07, 0.62, 0.02, 0.14);
          priceRail(lib, batch, 0, 0.012 + l * 0.13, 0.072 - l * 0.07, 0.62, 0.032, l * 0.3);
          for (let k = 0; k < 7; k++) carton(lib, batch, 'snacks', (k * 3 + l * 2) % 8, -0.26 + k * 0.087, 0.024 + l * 0.13, -l * 0.07, 0.075, 0.095, 0.04, (k % 3 - 1) * 0.05);
        }
      });
      // Today's canned special by the door
      for (let r = 0; r < 4; r++) for (let k = 0; k < 4 - r; k++) for (let m = 0; m < 3; m++) drinkCan(lib, batch, -96.02 + m * 0.11 + 0, 1.1 + r * 0.167, 51.36 + (k - (3 - r) / 2) * 0.095, r % 2 ? DRINK.orange : DRINK.cola, { k: 1.36, yaw: -Math.PI / 2, seg: 14 });
      batch.ground(lib.overlay(lib.flat(0x2c4a3e, 1), 3), -102.6, -99.4, 59.4, 61.6, WALK_Y + 0.018);
      break;
    }
    case 'pharmacy': {
      // Backlit medicine drawers fill the dispensary wall
      const z = b.bounds.minZ + 0.45;
      parts.box(0xf4f9fb, -98.75, 1.6, z - 0.08, 12.5, 3.0, 0.3);
      for (let r = 0; r < 6; r++) for (let k = 0; k < 20; k++) {
        const x = -104.7 + k * 0.626;
        parts.box((r * 5 + k) % 7 === 0 ? 0x5cc4e8 : (r + k) % 5 === 0 ? 0xa8dfc6 : 0xffffff, x, 0.42 + r * 0.44, z + 0.1, 0.58, 0.39, 0.06);
        parts.box(0x8fa3b0, x, 0.42 + r * 0.44, z + 0.14, 0.16, 0.03, 0.02);
      }
      batch.box(lib.emissive(0xbfeaff, 1.5), -98.75, 3.16, z + 0.12, 12.5, 0.05, 0.08, { cast: false });
      wallSign(lib, batch, '調剤室', { width: 3.6, height: 0.7, background: '#0a6fae', color: '#ffffff', emissive: 0.7 }, -100, 3.75, z + 0.1, 0);
      wallSign(lib, batch, 'PRESCRIPTIONS  処方せん', { width: 6.4, height: 0.62, background: '#ffffff', color: '#0a6fae', border: '#5cc4e8', emissive: 0.5 }, -106.8, 3.5, -36.75, 0);
      wallSign(lib, batch, 'BEAUTY & HEALTH', { width: 6.4, height: 0.62, background: '#0d9a86', color: '#ffffff', emissive: 0.55 }, -93.2, 3.5, -36.75, 0);
      for (const cx of [-108.6, -106.6, -104.6, -95.4, -93.4, -91.4]) {
        // Waiting chairs under the partition signs
        parts.box(0x3e8fd0, cx, 0.48, -36.3, 0.56, 0.07, 0.52);
        parts.box(0x3e8fd0, cx, 0.82, -36.56, 0.56, 0.56, 0.06, { rx: -0.12 });
        parts.box(0x8fa3b0, cx, 0.26, -36.3, 0.06, 0.4, 0.42);
      }
      batch.ground(lib.overlay(lib.flat(0xc3e6f2, 0.5), 3), -101.7, -98.3, -36.7, -26.4, WALK_Y + 0.018);
      posTerminal(lib, batch, parts, -98.1, 1.1, -41.45, Math.PI);
      for (let r = 0; r < 3; r++) for (let k = 0; k < 5; k++) carton(lib, batch, 'medicine', (k + r * 3) % 8, -102.9 + k * 0.2, 1.1 + r * 0.117, -41.2 - r * 0.03, 0.18, 0.115, 0.09, (k % 3 - 1) * 0.06);
      // Hand gel by the till
      parts.cyl(0xe9f7fb, -97.2, 1.18, -41.1, 0.045, 0.048, 0.16, 20);
      parts.cyl(0x0a6fae, -97.2, 1.275, -41.1, 0.02, 0.03, 0.03, 14);
      parts.cyl(0xffffff, -97.2, 1.31, -41.1, 0.007, 0.007, 0.05, 8);
      parts.box(0xffffff, -97.2, 1.335, -41.075, 0.018, 0.012, 0.06);
      pottedPlant(parts, -110.8, -27.4, 1, 0xf4f9fb);
      break;
    }
    case 'pawn_shop': {
      const wallZ = 51.24;
      parts.box(0x3a2a1c, -25, 2.2, wallZ + 0.03, 8.6, 3.4, 0.06);
      parts.box(0x3a2a1c, -11, 2.2, wallZ + 0.03, 8.6, 3.4, 0.06);
      // Pawned guitars on the west panel, a stack of televisions on the east
      const guitar = [0xc8553d, 0xe3a23b, 0x2f7f86, 0x22252b, 0xd9b98a];
      for (let i = 0; i < 5; i++) {
        const gx = -28.2 + i * 1.6;
        parts.cyl(guitar[i], gx, 1.62, wallZ + 0.14, 0.26, 0.26, 0.09, 20, { rx: Math.PI / 2 });
        parts.cyl(guitar[i], gx, 1.95, wallZ + 0.14, 0.2, 0.2, 0.09, 20, { rx: Math.PI / 2 });
        parts.cyl(0x15100c, gx, 1.8, wallZ + 0.19, 0.075, 0.075, 0.012, 14, { rx: Math.PI / 2 });
        parts.box(0x5a3b26, gx, 2.55, wallZ + 0.15, 0.07, 1.0, 0.05);
        parts.box(0x3a2417, gx, 3.12, wallZ + 0.15, 0.13, 0.22, 0.05);
      }
      for (let i = 0; i < 6; i++) {
        const tx = -14 + (i % 3) * 2.6;
        const ty = 1.55 + Math.floor(i / 3) * 1.35;
        parts.box(0x14161a, tx, ty, wallZ + 0.16, 2.2, 1.2, 0.14);
        batch.box(lib.emissive([0x2b7fd0, 0xd0506b, 0x2fae8d, 0x8a5bd0, 0xe08a2f, 0x3aa0c8][i], 0.8), tx, ty, wallZ + 0.24, 2.04, 1.04, 0.01, { cast: false });
      }
      wallSign(lib, batch, 'CASH 4 GOLD', { width: 4.4, height: 0.8, background: '#1a1206', color: '#ffd257', glow: '#ff9a1f', emissive: 1.3 }, -25, 4.3, wallZ + 0.08, 0);
      wallSign(lib, batch, '電器・買取', { width: 4.4, height: 0.8, background: '#0c1524', color: '#8fe4ff', glow: '#26b8ff', emissive: 1.3 }, -11, 4.3, wallZ + 0.08, 0);
      // Back office shelving
      for (let l = 0; l < 4; l++) {
        parts.box(0x5b6570, -9.3, 0.4 + l * 0.62, 44.62, 6, 0.06, 0.6);
        for (let k = 0; k < 7; k++) parts.box([0x23272e, 0x8b949e, 0xb0623c, 0x3b5f8a, 0xd9cfbd][(k + l * 3) % 5], -11.8 + k * 0.82, 0.62 + l * 0.62, 44.62, 0.5, 0.2 + rnd() * 0.24, 0.42);
      }
      posTerminal(lib, batch, parts, -25.75, 1.1, 47.5, Math.PI);
      cabinetLabel(lib, batch, '$380|$520|$290|$740|$460', -25, 1.16, wallZ + 0.09, 8, 0.15, '#ffd257');
      cabinetLabel(lib, batch, '$890|$1,150|$640', -11.4, 0.82, wallZ + 0.09, 7.8, 0.15, '#8fe4ff');
      pawnSmalls(lib, batch, parts, -22.95, 1.1, 47.55);
      batch.ground(lib.overlay(lib.flat(0x3a3f47, 1), 3), -20, -16, 58, 63.6, WALK_Y + 0.018);
      break;
    }
    case 'jewelry_store': {
      carpet(lib, batch, 0x7d1f33, 89, 1.6, 51, 63.7);
      wallSign(lib, batch, 'AURELIA', { width: 4.6, height: 0.8, background: '#1d2230', color: '#f8d98a', font: 'serif', emissive: 0.8 }, 89, 3.7, 44.28, 0);
      for (const x of [81, 97]) {
        batch.box(lib.gold(), x, 1.7, 50.79, 6.4, 0.06, 0.06);
        batch.box(lib.gold(), x, 3.1, 50.79, 6.4, 0.06, 0.06);
        batch.box(lib.flat(0x7d1f33, 0.9), x, 2.4, 50.77, 6.4, 1.34, 0.03);
        for (let i = 0; i < 7; i++) {
          const ox = x - 2.7 + i * 0.9;
          parts.sphere(0xf4ecdf, ox, 2.35, 50.88, 0.16, 1, 1.5, 0.6);
          batch.add(lib.gold(), new THREE.TorusGeometry(0.14, 0.02, 6, 16), ox, 2.36, 51.0, { cast: false });
        }
        batch.box(lib.emissive(0xffe6b0, 1.8), x, 3.2, 50.86, 6.2, 0.03, 0.08, { cast: false });
      }
      for (const [px, pz, half] of [[83, 57.2, 1.2], [89, 55.2, 1.4], [95, 57.2, 1.2]] as const) for (const e of [-1, 1]) ringTray(lib, batch, parts, px + e * (half - 0.17), 1.0, pz);
      // Chandelier over the centre case
      batch.cyl(lib.gold(), 89, 4.75, 57.6, 0.03, 0.03, 0.9, 6);
      batch.add(lib.gold(), new THREE.TorusGeometry(0.75, 0.035, 8, 30), 89, 4.3, 57.6, { rx: Math.PI / 2 });
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        batch.add(lib.emissive(0xffefc8, 2.4), new THREE.SphereGeometry(0.06, 8, 6), 89 + Math.cos(a) * 0.75, 4.4, 57.6 + Math.sin(a) * 0.75, { cast: false });
        batch.add(lib.glass(0xe8f6ff, 0.5), new THREE.OctahedronGeometry(0.08), 89 + Math.cos(a) * 0.62, 4.14, 57.6 + Math.sin(a) * 0.62, { cast: false });
      }
      pottedPlant(parts, 77.2, 62.4, 1, 0xd4a028);
      pottedPlant(parts, 100.8, 62.4, 1, 0xd4a028);
      break;
    }
    case 'art_gallery': {
      carpet(lib, batch, 0x8d2329, 90, 1.5, -26.6, -22.4);
      // Hero wall facing the entrance, side bays and the curator's wing behind it
      for (const [i, x, w] of [[0, 86.1, 3.2], [2, 90, 3.4], [1, 93.9, 3.2]] as const) framedPainting(lib, batch, i, x, 3.0, -34.75, w, 2.1, 0);
      for (const [i, x] of [[3, 85.6], [4, 94.4]] as const) framedPainting(lib, batch, i, x, 3.0, -35.25, 3.4, 2.1, Math.PI);
      for (const [i, x] of [[0, 84.4], [4, 95.6], [3, 101]] as const) framedPainting(lib, batch, i, x, 2.9, -47.72, 3.0, 2.0, 0);
      wallSign(lib, batch, '館長室', { width: 2.6, height: 0.6, background: '#23262c', color: '#f4efe6', font: 'serif', emissive: 0.5 }, 90, 3.4, -47.7, 0);
      // Rope barriers around each plinth
      for (const cx of [83, 90, 97]) for (const [dx, dz, rot] of [[0, 1.75, 0], [0, -1.75, 0], [1.75, 0, 1], [-1.75, 0, 1]] as const) {
        batch.box(lib.flat(0x9b2335, 0.9), cx + dx, 0.82, -29 + dz, rot ? 0.05 : 2.9, 0.06, rot ? 2.9 : 0.05);
      }
      for (const cx of [83, 90, 97]) for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        batch.cyl(lib.gold(), cx + sx * 1.5, 0.48, -29 + sz * 1.75, 0.032, 0.032, 0.92, 8);
        batch.cyl(lib.gold(), cx + sx * 1.5, 0.09, -29 + sz * 1.75, 0.14, 0.16, 0.05, 12);
      }
      for (const cx of [86.4, 93.6]) {
        parts.box(0x2b2f36, cx, 0.46, -40.6, 2.4, 0.12, 0.8);
        for (const s of [-1, 1]) parts.box(0x9aa4ad, cx + s * 0.95, 0.24, -40.6, 0.08, 0.34, 0.6);
      }
      parts.box(0x5a4230, 78.4, 0.6, -25, 2.4, 1.0, 0.9);
      parts.box(0xe9e2d6, 78.4, 1.13, -25, 2.6, 0.07, 1.05);
      break;
    }
    case 'bank': {
      carpet(lib, batch, 0x7a2230, 0, 1.8, -120.8, -98.4);
      for (const s of [-1, 1]) {
        // Teller wall panels, brass queue posts and planters
        wallSign(lib, batch, s < 0 ? 'TELLER 1' : 'TELLER 2', { width: 3.6, height: 0.66, background: '#3a2a16', color: '#ffdf94', font: 'serif', emissive: 0.7 }, s * 11, 4.5, -117.68, 0);
        batch.box(lib.surface('wood', 0x7b5634, 0.6), s * 13.4, 1.75, -117.69, 20, 3.5, 0.08);
        for (let i = 0; i < 7; i++) batch.box(lib.gold(), s * (4.4 + i * 3), 1.75, -117.64, 0.05, 3.4, 0.03, { cast: false });
        for (let i = 0; i < 4; i++) {
          batch.cyl(lib.gold(), s * 3.2, 0.5, -100.5 - i * 2, 0.035, 0.035, 1, 8);
          batch.cyl(lib.gold(), s * 3.2, 0.08, -100.5 - i * 2, 0.16, 0.18, 0.06, 12);
          if (i < 3) batch.box(lib.flat(0x9b2335, 0.9), s * 3.2, 0.86, -101.5 - i * 2, 0.05, 0.07, 1.95);
        }
        pottedPlant(parts, s * 21.8, -101.4, 1.5);
        pottedPlant(parts, s * 21.8, -115.8, 1.5);
        // Bullet-resistant teller screens either side of the deposit tray
        batch.box(lib.glass(0xa9dbe6, 0.24), s * 14.2, 1.85, -108, 3.9, 1.3, 0.05, { cast: false });
        batch.box(lib.glass(0xa9dbe6, 0.24), s * 7.8, 1.85, -108, 3.9, 1.3, 0.05, { cast: false });
        for (const o of [5.8, 9.75, 12.25, 16.2]) batch.box(lib.gold(), s * o, 1.85, -108, 0.06, 1.3, 0.08);
        // Writing desks against the windows
        parts.box(0x5d442b, s * 21.6, 0.95, -108.4, 1.0, 0.08, 3.4);
        parts.box(0x4a3521, s * 21.6, 0.5, -108.4, 0.4, 0.86, 2.6);
        // Deposit-box walls inside the vault
        for (let r = 0; r < 7; r++) for (let k = 0; k < 14; k++) {
          parts.box((r + k) % 5 === 0 ? 0xc79a3e : 0x9aa4af, s * 11.62, 0.5 + r * 0.58, -135.15 + k * 0.94, 0.12, 0.52, 0.88);
          parts.sphere(0x4b5563, s * 11.54, 0.5 + r * 0.58, -135.15 + k * 0.94, 0.05, 1, 1, 1, 6);
        }
      }
      batch.ground(lib.overlay(lib.flat(0x59626d, 0.45, 0.6), 3), -11.67, 11.67, -135.67, -122.4, WALK_Y + 0.016);
      wallSign(lib, batch, '立入禁止 / VAULT', { width: 4.6, height: 0.66, background: '#7a1420', color: '#ffffff', border: '#ffd9a0', emissive: 0.8 }, 0, 5.4, -121.66, 0);
      for (const z of [-125.5, -129.5, -133.5]) {
        batch.box(lib.flat(0x4b5563, 0.4, 0.7), 0, 5.6, z, 23, 0.16, 0.22);
        batch.box(lib.emissive(0xffdf9e, 1.8), 0, 5.48, z, 7, 0.06, 0.18, { cast: false });
      }
      break;
    }
    case 'laundromat': {
      // Neon trim, checkerboard aisle, dryers and a detergent vendor
      const neon = lib.emissive(0x22e6ff, 2.2);
      for (const y of [3.35, 3.55]) batch.box(neon, -20, y, -45.72, 19, 0.05, 0.05, { cast: false });
      wallSign(lib, batch, 'SUDS & SPIN', { width: 6.4, height: 1.0, background: '#063844', color: '#d8fdff', glow: '#12dcff', emissive: 1.4 }, -20, 2.7, -45.74, 0);
      for (let i = 0; i < 18; i++) for (let k = 0; k < 6; k++) {
        if ((i + k) % 2) continue;
        batch.ground(lib.overlay(lib.flat(0x2aa7bd, 0.45), 3), -29 + i, -28 + i, -41.4 + k, -40.4 + k, WALK_Y + 0.016);
      }
      for (const [x, yaw] of [[-29.35, Math.PI / 2], [-10.65, -Math.PI / 2]] as const) for (let i = 0; i < 3; i++) {
        fixture(batch, parts, x, WALK_Y, -39 + i * 1.3, yaw, () => {
          parts.box(0xe6eef2, 0, 1.0, 0, 1.2, 2.0, 0.7);
          for (const y of [0.55, 1.45]) {
            parts.add(new THREE.TorusGeometry(0.3, 0.045, 8, 26), 0xb7c4cb, 0, y, 0.36);
            batch.add(lib.emissive(0xffb45c, 0.7), new THREE.CircleGeometry(0.28, 24), 0, y, 0.357, { cast: false });
          }
        });
      }
      parts.box(0x1d6fa8, -12, 1.05, -28.7, 1.5, 2.0, 0.7);
      for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) parts.box(SHOP_PALETTE[(r + k) % 7], -12.45 + k * 0.3, 0.6 + r * 0.38, -29.08, 0.2, 0.26, 0.06);
      for (const cx of [-27, -25.4, -23.8]) {
        parts.box(0xff8f4a, cx, 0.5, -29, 0.6, 0.07, 0.56);
        parts.box(0xff8f4a, cx, 0.86, -28.74, 0.6, 0.6, 0.06, { rx: 0.12 });
        parts.box(0x8fa3b0, cx, 0.27, -29, 0.06, 0.42, 0.42);
      }
      for (const [x, z] of [[-24.6, -37.4], [-15.4, -34.6]] as const) {
        // Rolling laundry carts
        parts.box(0xf3d25c, x, 0.55, z, 0.9, 0.5, 0.62);
        parts.sphere(0xf7f4ec, x - 0.12, 0.84, z, 0.3, 1.2, 0.6, 0.9);
        parts.sphere(0x5cc4e8, x + 0.18, 0.84, z + 0.06, 0.22, 1.2, 0.7, 0.9);
        for (const s of [-1, 1]) for (const k of [-1, 1]) parts.sphere(0x2b3138, x + s * 0.36, 0.13, z + k * 0.24, 0.06, 1, 1, 1, 8);
      }
      break;
    }
    case 'shell_office': {
      const wallX = b.bounds.maxX - 0.27;
      batch.box(lib.surface('wood', 0x3a2c25, 0.55), wallX - 0.03, 2.2, 53, 0.08, 4.2, 9.6);
      wallSign(lib, batch, 'HARBOR CORPORATION', { width: 6.4, height: 0.86, background: '#0c1218', color: '#d5fff0', glow: '#10b981', border: '#1f6f57', emissive: 0.9 }, wallX - 0.09, 3.1, 53, -Math.PI / 2);
      for (const z of [48.6, 57.4]) batch.box(lib.emissive(0x10b981, 1.7), wallX - 0.1, 2.2, z, 0.04, 4.2, 0.06, { cast: false });
      // Chair of the "managing director", visitor chairs, bookshelves and a lounge rug
      parts.box(0x14181d, 178, 0.55, 53, 0.72, 0.14, 0.72);
      parts.box(0x14181d, 178.36, 1.12, 53, 0.14, 1.1, 0.7, { rz: -0.1 });
      parts.cyl(0x8c979f, 178, 0.28, 53, 0.05, 0.28, 0.46, 10);
      for (const z of [51.6, 54.4]) {
        parts.box(0x1f5a48, 172.9, 0.5, z, 0.8, 0.14, 0.8);
        parts.box(0x1f5a48, 172.54, 0.86, z, 0.12, 0.72, 0.8, { rz: 0.1 });
        for (const s of [-1, 1]) parts.box(0x8c979f, 172.9, 0.26, z + s * 0.34, 0.7, 0.42, 0.04);
      }
      batch.ground(lib.overlay(lib.flat(0x1d4a3e, 1), 3), 169.5, 180, 49.2, 56.8, WALK_Y + 0.018);
      batch.ground(lib.overlay(lib.flat(0x2a6b59, 1), 4), 169.9, 179.6, 49.6, 56.4, WALK_Y + 0.02);
      for (const [z, yaw] of [[44.5, 0], [61.5, Math.PI]] as const) fixture(batch, parts, 176, WALK_Y, z, yaw, () => {
        parts.box(0x1b2129, 0, 1.0, -0.06, 5, 2.0, 0.1);
        for (let l = 0; l < 4; l++) {
          parts.box(0x2b3540, 0, 0.1 + l * 0.6, 0.06, 5, 0.05, 0.34);
          for (let k = 0; k < 22; k++) if ((k * 7 + l * 3) % 6 !== 0) parts.box([0x2f6f5c, 0x7a2f2a, 0x2b4a70, 0xcdbb94, 0x3a3f47][(k + l) % 5], -2.3 + k * 0.21, 0.3 + l * 0.6, 0.06, 0.15, 0.34, 0.24);
        }
      });
      pottedPlant(parts, 162.2, 46.2, 1.2, 0x1b232c);
      pottedPlant(parts, 162.2, 59.8, 1.2, 0x1b232c);
      parts.box(0x23303c, 164.5, 0.36, 58.6, 3, 0.34, 0.9);
      parts.box(0x23303c, 164.5, 0.72, 59, 3, 0.7, 0.2, { rx: 0.1 });
      dressCorporate(lib, batch, parts);
      break;
    }
  }
}

/** The parts of the corporate office worth robbing: market wall, server racks, a boardroom and the prototype's plinth light. */
function dressCorporate(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder): void {
  const screen = (key: string, hue: string, title: string, values: number[]): THREE.MeshStandardMaterial =>
    lib.canvas(`corp:${key}`, 384, 224, (ctx, w, h) => {
      ctx.fillStyle = '#04120f';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(140,255,210,0.14)';
      for (let y = 40; y < h; y += 30) ctx.strokeRect(0, y, w, 0.5);
      ctx.strokeStyle = hue;
      ctx.lineWidth = 6;
      ctx.beginPath();
      values.forEach((v, i) => (i ? ctx.lineTo(20 + (i * (w - 40)) / (values.length - 1), v) : ctx.moveTo(20, v)));
      ctx.stroke();
      ctx.fillStyle = '#e8fff6';
      ctx.font = '800 26px "Hiragino Sans", sans-serif';
      ctx.fillText(title, 20, 34);
    }, 1.25);
  const screens = [
    screen('a', '#2affa8', 'HARBOR 株価 +12%', [170, 150, 160, 120, 128, 90, 98, 62]),
    screen('b', '#5ac8ff', '貨物ルート 24H', [90, 120, 80, 140, 100, 150, 110, 130]),
    screen('c', '#ff6f8a', '警備状況：正常', [140, 138, 142, 139, 141, 138, 142, 140])
  ];
  // Market wall above the lounge, facing the entrance hall
  parts.box(0x0d1217, 165.6, 2.6, 61.66, 7.4, 1.5, 0.08);
  screens.forEach((m, i) => batch.add(m, new THREE.PlaneGeometry(2.3, 1.34), 163.2 + i * 2.4, 2.6, 61.6, { ry: Math.PI, keepUv: true, cast: false }));
  // Server racks in the far corner
  for (let i = 0; i < 3; i++) fixture(batch, parts, 180.9, WALK_Y, 57.9 + i * 0.95, -Math.PI / 2, () => {
    parts.box(0x11161c, 0, 1.05, 0, 0.88, 2.1, 0.9);
    for (let u = 0; u < 9; u++) {
      parts.box(0x27303a, 0, 0.24 + u * 0.21, 0.455, 0.76, 0.16, 0.02);
      batch.box(lib.emissive((u + i) % 4 === 0 ? 0x5ac8ff : 0x2affa8, 2), -0.26 + ((u * 5 + i) % 6) * 0.06, 0.24 + u * 0.21, 0.468, 0.09, 0.025, 0.006, { cast: false });
    }
  });
  // Frosted partition between hall and executive side, open in the middle
  for (const [z0, z1] of [[46.4, 50.4], [56.6, 60.4]] as const) {
    const z = (z0 + z1) / 2;
    batch.box(lib.glass(0xbfe8dc, 0.34), 171.4, 1.35, z, 0.05, 2.5, z1 - z0, { cast: false });
    for (const y of [0.1, 2.62]) parts.box(0x1b232c, 171.4, y, z, 0.1, 0.08, z1 - z0);
    for (const e of [z0, z1]) parts.box(0x1b232c, 171.4, 1.35, e, 0.1, 2.6, 0.08);
  }
  // Spotlit prototype plinth
  batch.box(lib.emissive(0x35e6ff, 1.6), 169, 1.02, 57.28, 2.1, 0.03, 0.03, { cast: false });
  batch.cyl(lib.flat(0x14181d, 0.4, 0.5), 169, 4.3, 58, 0.12, 0.2, 0.34, 14);
  batch.cyl(lib.emissive(0xdffbff, 2.6), 169, 4.12, 58, 0.17, 0.17, 0.02, 14, { cast: false });
}

/** Living-room and garage fittings that are not part of the layout's own props. */
function dressHome(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder): void {
  const G = WALK_Y;
  // Concrete garage slab, with a painted bay and an honest oil stain
  batch.ground(lib.overlay(lib.surface('concrete', 0xb9b5ad, 0.8), 3), 2, 14, -10, 4, G + 0.016);
  const paint = lib.overlay(lib.flat(0xf2b62c, 0.8), 4);
  for (const x of [5.6, 10.4]) batch.ground(paint, x - 0.07, x + 0.07, -6.4, 3.6, G + 0.02);
  batch.ground(paint, 5.6, 10.4, -6.47, -6.33, G + 0.02);
  const stain = new THREE.CircleGeometry(0.8, 20);
  stain.rotateX(-Math.PI / 2);
  stain.scale(1.3, 1, 0.8);
  batch.add(lib.overlay(lib.flat(0x55524e, 0.35), 4), stain, 8.4, G + 0.02, 1.2, { cast: false });

  // Floor lamp, bedside table, bookshelf, plants and bunting lights
  parts.cyl(0x3a2c22, -0.2, G + 0.03, 1.9, 0.2, 0.22, 0.06, 16);
  parts.cyl(0x3a2c22, -0.2, G + 0.85, 1.9, 0.022, 0.022, 1.6, 8);
  batch.cyl(lib.emissive(0xffcf8a, 1.5), -0.2, G + 1.78, 1.9, 0.18, 0.32, 0.4, 18, { cast: false });
  buildNightstand(lib, batch, parts, -9.42, G, 2.36, Math.PI);
  fixture(batch, parts, 1.5, G, 2.4, -Math.PI / 2, () => {
    parts.box(0x7a5236, 0, 1.0, -0.1, 2.2, 2.0, 0.06);
    for (const s of [-1, 1]) parts.box(0x7a5236, s * 1.1, 1.0, 0.04, 0.06, 2.0, 0.34);
    for (let l = 0; l < 5; l++) {
      parts.box(0x8f6242, 0, 0.05 + l * 0.48, 0.04, 2.2, 0.05, 0.34);
      if (l < 4) for (let k = 0; k < 11; k++) if ((k + l * 2) % 5) parts.box(SHOP_PALETTE[(k * 3 + l) % 7], -0.92 + k * 0.18, 0.22 + l * 0.48, 0.02, 0.12, 0.28 + ((k * 5) % 3) * 0.04, 0.2);
    }
  });
  pottedPlant(parts, -13.1, -9.1, 0.9, 0xd9764a);
  pottedPlant(parts, 1.2, -9.2, 0.9, 0x3f7f8a);
  const bulb = lib.emissive(0xffdc9a, 2.6);
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    const y = 3.95 - Math.abs(Math.sin(t * Math.PI * 3)) * 0.32;
    batch.add(bulb, new THREE.SphereGeometry(0.045, 8, 6), -13.6 + t * 15.2, y, -4.9, { cast: false });
    parts.box(0x2c2620, -13.6 + t * 15.2, y + 0.06, -4.9, 1.0, 0.012, 0.012);
  }
  // Desk chair, window curtains, duffels ready by the door
  parts.box(0x2b3138, -10, G + 0.46, -4.9, 0.56, 0.08, 0.56);
  parts.box(0x2b3138, -10, G + 0.86, -4.62, 0.54, 0.66, 0.07, { rx: 0.1 });
  parts.cyl(0x8c979f, -10, G + 0.23, -4.9, 0.035, 0.26, 0.42, 8);
  parts.capsule(0x30343c, -1.9, G + 0.24, 3.3, 0.24, 0.6, { rz: Math.PI / 2 });
  parts.capsule(0x3f5a43, -3.2, G + 0.24, 3.2, 0.24, 0.6, { rz: Math.PI / 2 });
  // Sunset poster over the sofa
  const poster = lib.canvas('home-poster', 384, 256, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#2f7f86');
    g.addColorStop(0.55, '#f7a54a');
    g.addColorStop(1, '#d8573e');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#ffeec2';
    ctx.beginPath();
    ctx.arc(w / 2, h * 0.6, 48, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1e3a4a';
    ctx.fillRect(0, h * 0.72, w, h * 0.28);
    ctx.font = 'italic 900 44px "Arial Black", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff6df';
    ctx.fillText('PALM BAY', w / 2, h * 0.9);
  }, 0.12);
  parts.box(0x3a2417, 1.75, 2.35, 0.2, 0.05, 1.5, 2.2);
  batch.add(poster, new THREE.PlaneGeometry(2.04, 1.36), 1.715, 2.35, 0.2, { ry: -Math.PI / 2, keepUv: true, cast: false });

  // Garage: storage shelves, tyre stack, jerry cans, sign and hanging work lamp
  fixture(batch, parts, 7.4, G, -9.4, 0, () => {
    for (let l = 0; l < 4; l++) {
      parts.box(0x6c7781, 0, 0.12 + l * 0.66, 0, 6.6, 0.05, 0.62);
      if (l === 3) continue;
      for (let k = 0; k < 8; k++) {
        const kind = (k * 5 + l * 3) % 4;
        const ox = -2.9 + k * 0.82;
        if (kind === 0) parts.box(0xc1935c, ox, 0.38 + l * 0.66, 0, 0.6, 0.46, 0.5);
        else if (kind === 1) parts.cyl([0xc4302b, 0x3b82c4, 0xf2b62c][(k + l) % 3], ox, 0.34 + l * 0.66, 0.02, 0.15, 0.15, 0.38, 14);
        else if (kind === 2) parts.box(0x2f6f86, ox, 0.31 + l * 0.66, 0, 0.62, 0.32, 0.42);
      }
    }
    for (const s of [-1, 0, 1]) for (const k of [-1, 1]) parts.box(0x4a545d, s * 3.25, 1.08, k * 0.28, 0.07, 2.16, 0.07);
  });
  for (let i = 0; i < 4; i++) parts.add(new THREE.TorusGeometry(0.33, 0.14, 10, 24), 0x1d1f22, 3.1, G + 0.15 + i * 0.27, 2.9, { rx: Math.PI / 2 });
  parts.box(0xc4302b, 13.2, G + 0.3, 1.4, 0.42, 0.56, 0.24);
  parts.box(0xc4302b, 13.2, G + 0.3, 1.9, 0.42, 0.56, 0.24);
  wallSign(lib, batch, "LENNY'S GARAGE", { width: 5.4, height: 0.86, background: '#1a1410', color: '#ffd9a0', glow: '#ff6a2a', border: '#ff9a4a', font: 'script', emissive: 1.4 }, 7.4, 3.5, -9.7, 0);
  const lampShade = lib.flat(0x2f6f5c, 0.5, 0.3);
  for (const z of [-5, -0.6]) {
    parts.box(0x23272c, 8, 4.0, z, 0.02, 0.7, 0.02);
    batch.cyl(lampShade, 8, 3.55, z, 0.12, 0.5, 0.26, 20);
    batch.cyl(lib.emissive(0xfff0cf, 2.6), 8, 3.43, z, 0.4, 0.4, 0.03, 20, { cast: false });
  }
  // Rolled-up sectional door tucked under the ceiling, tracks and opener
  for (let i = 0; i < 6; i++) parts.box(i % 2 ? 0xe9e2d2 : 0xded5c2, 8, 4.12, 3.2 - i * 0.62, 7.6, 0.07, 0.58);
  for (const s of [-1, 1]) {
    parts.box(0x9aa4ad, 8 + s * 3.88, 4.0, 1.8, 0.07, 0.09, 3.9);
    parts.box(0x9aa4ad, 8 + s * 3.72, 2.0, 3.7, 0.07, 4.0, 0.09);
  }
}

const ceilingMaterial = (lib: MaterialLibrary): THREE.MeshStandardMaterial =>
  lib.material('ceiling', () => new THREE.MeshStandardMaterial({ color: 0xd9d2c4, emissive: 0xfff0d8, emissiveIntensity: 0.34, roughness: 1 }));

const harborBeacon = (lib: MaterialLibrary): THREE.MeshStandardMaterial =>
  lib.material('harbor-beacon', () => new THREE.MeshStandardMaterial({ color: 0x0c5a3e, emissive: 0x14ffa4, emissiveIntensity: 3, roughness: 0.3 }));

function buildEnterable(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, b: EnterableBuildingSpec, rnd: Rng): THREE.Group {
  const { minX, maxX, minZ, maxZ } = b.bounds;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;

  const lounge = b.id === 'girls_bar';
  const marble = lounge || b.id === 'bank' || b.id === 'jewelry_store' || b.id === 'art_gallery' || b.id === 'shell_office';
  const floorMat = lib.overlay(lib.surface(marble ? 'marble' : 'tile', b.floorColor, 0.32), 2);
  batch.ground(floorMat, minX, maxX, minZ, maxZ, WALK_Y + 0.012);
  for (const w of b.walls) buildWall(lib, batch, b, w);
  if (b.backDoor) {
    // Wall carried across the top of the service door
    const { center, height, width, thickness } = b.backDoor;
    const span = width - thickness;
    const ns = b.backDoor.facing === 'N' || b.backDoor.facing === 'S';
    batch.box(wallSurface(lib, b.id, b.wallColor), center.x, (height + b.height) / 2, center.z, ns ? span : thickness, b.height - height, ns ? thickness : span);
  }
  for (const p of b.interiorProps) buildProp(lib, batch, parts, b, p, rnd);
  dressInterior(lib, batch, parts, b, rnd);
  buildStorefront(lib, batch, parts, b);

  // Roof lives in its own group so it can be lifted if a camera ever rises above it
  const roof = new THREE.Group();
  roof.name = `roof:${b.id}`;
  const rb = new GeometryBatch();
  const roofMat = lib.surface('stucco', b.roofColor, 0.95);
  const eave = 0.6;
  const h = b.height;
  const w = maxX - minX + eave * 2;
  const d = maxZ - minZ + eave * 2;
  rb.box(roofMat, cx, h + 0.17, cz, w, 0.3, d);
  const trim = lib.flat(b.accentColor, 0.65, 0.05);
  for (const s of [-1, 1]) {
    rb.box(roofMat, cx, h + 0.62, cz + s * (d / 2 - 0.14), w, 0.62, 0.28);
    rb.box(roofMat, cx + s * (w / 2 - 0.14), h + 0.62, cz, 0.28, 0.62, d - 0.56);
    rb.box(trim, cx, h + 0.97, cz + s * (d / 2 - 0.14), w + 0.1, 0.1, 0.4);
    rb.box(trim, cx + s * (w / 2 - 0.14), h + 0.97, cz, 0.4, 0.1, d - 0.66);
  }
  if (!lounge) {
    const ceiling = new THREE.PlaneGeometry(maxX - minX, maxZ - minZ);
    ceiling.rotateX(Math.PI / 2);
    rb.add(ceilingMaterial(lib), ceiling, cx, h + 0.01, cz, { cast: false });
  } else velvetCeiling(lib, rb, b);
  const cool = b.id === 'corner_store' || b.id === 'pharmacy' || b.id === 'laundromat';
  const fixtureMat = lib.emissive(cool ? 0xf4f9ff : 0xffe3b0, 1.9);
  const nx = lounge ? 0 : Math.round((maxX - minX) / 6.5);
  const nz = Math.round((maxZ - minZ) / 6);
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) {
      const fx = minX + ((i + 0.5) / nx) * (maxX - minX);
      const fz = minZ + ((j + 0.5) / nz) * (maxZ - minZ);
      rb.box(lib.flat(0xd9d2c4, 0.6), fx, h - 0.03, fz, 2.3, 0.08, 0.62, { cast: false });
      rb.box(fixtureMat, fx, h - 0.08, fz, 2.1, 0.05, 0.42, { cast: false });
    }
  }
  addRooftopKit(lib, rb, b.bounds, h + 0.32, rnd, b.id === 'bank' ? 4 : 2);
  if (b.id === 'shell_office') buildHarborSign(lib, rb, b, harborBeacon(lib));
  rb.build(roof);
  return roof;
}

/** Clear height between the roof and the sign, enough to look over the neighbouring blocks. */
const HARBOR_LIFT = 5.6;

/** Emerald tower sign over the corporate office, lit day and night, legible from every approach. */
function buildHarborSign(lib: MaterialLibrary, batch: GeometryBatch, b: EnterableBuildingSpec, beacon: THREE.Material): void {
  const x = (b.bounds.minX + b.bounds.maxX) / 2;
  const z = (b.bounds.minZ + b.bounds.maxZ) / 2;
  const roof = b.height + 0.32;
  const steel = lib.flat(0x2a323a, 0.45, 0.6);
  const W = 16;
  const H = 5;
  const y = roof + HARBOR_LIFT + H / 2;
  // Open lattice, then a four-sided light box
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    batch.box(steel, x + sx * 5.2, roof + HARBOR_LIFT / 2, z + sz * 5.2, 0.3, HARBOR_LIFT + 0.4, 0.3);
    batch.box(steel, x + sx * 5.2, roof + 0.06, z + sz * 5.2, 0.7, 0.12, 0.7);
  }
  for (const s of [-1, 1]) for (const k of [-1, 1]) {
    const rise = HARBOR_LIFT / 2;
    const brace = Math.hypot(5.2, rise);
    for (const [j, flip] of [[0, 1], [1, -1]] as const) {
      const by = roof + rise * (j + 0.5);
      batch.box(steel, x + k * 2.6, by, z + s * 5.2, brace, 0.12, 0.12, { rz: flip * k * Math.atan2(rise, 5.2) });
      batch.box(steel, x + s * 5.2, by, z + k * 2.6, 0.12, 0.12, brace, { rx: -flip * k * Math.atan2(rise, 5.2) });
    }
  }
  const back = lib.flat(0x07110e, 0.5, 0.3);
  const tube = lib.emissive(0x10e39a, 2.2);
  const style: SignStyle = { width: W, height: H, background: '#04231a', color: '#f2fffa', glow: '#10f0a0', border: '#35ffb8', emissive: 1.15 };
  const face = lib.sign('HARBOR CORP', style);
  const jp = lib.sign('ハーバー社', style);
  for (let i = 0; i < 4; i++) batch.at(x, y, z, (i * Math.PI) / 2, () => {
    batch.box(back, 0, 0, W / 2 - 0.2, W, H + 0.3, 0.3);
    // Both names on every side, one over the other
    const half = (H - 0.1) / 2;
    for (const [mat, k] of [[face, 1], [jp, -1]] as const) batch.add(mat, new THREE.PlaneGeometry(W - 0.5, half), 0, (k * half) / 2 + k * 0.02, W / 2 - 0.04, { keepUv: true, cast: false });
    for (const k of [-1, 1]) batch.box(tube, 0, k * (H / 2 + 0.2), W / 2 - 0.02, W + 0.1, 0.1, 0.1, { cast: false });
  });
  // Mast and beacon
  const mast = y + H / 2;
  batch.cyl(steel, x, mast + 2.4, z, 0.1, 0.24, 5, 12);
  for (const s of [-1, 1]) {
    batch.box(steel, x + s * 3.7, mast, z, 7.4, 0.16, 0.16);
    batch.box(steel, x, mast, z + s * 3.7, 0.16, 0.16, 7.4);
  }
  for (const h of [1.5, 3]) batch.box(steel, x, mast + h, z, 1.5 - h * 0.3, 0.07, 0.07);
  batch.cyl(steel, x, mast + 4.95, z, 0.42, 0.36, 0.14, 20);
  batch.cyl(beacon, x, mast + 5.3, z, 0.3, 0.34, 0.56, 20, { cast: false });
  batch.add(beacon, new THREE.SphereGeometry(0.3, 20, 10, 0, TAU, 0, Math.PI / 2), x, mast + 5.58, z, { cast: false });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) batch.add(beacon, new THREE.SphereGeometry(0.16, 12, 8), x + sx * (W / 2 - 0.2), y + H / 2 + 0.32, z + sz * (W / 2 - 0.2), { cast: false });
}
/** Fascia, signage and entrance treatment; everything stays above head height over the doorway. */
function buildStorefront(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, b: EnterableBuildingSpec): void {
  const accent = lib.flat(b.accentColor, 0.6, 0.1);
  const stone = lib.surface('marble', 0xefe6d2, 0.55);
  const dir = b.doorFacing;
  const face = facade(b.bounds, dir);
  const yaw = DIR_YAW[dir];
  const classical = b.id === 'bank' || b.id === 'art_gallery';
  const fasciaH = b.height > 6 ? 1.7 : b.id === 'girls_bar' ? 1.85 : 1.35;
  const fasciaY = b.height - fasciaH / 2 + 0.25;
  const signW = Math.min(b.id === 'bank' ? 17 : b.id === 'girls_bar' ? 8.4 : 11, face.length - 3);
  const signH = fasciaH * 0.84;
  const sign = lib.sign(b.displaySign, { ...ENTERABLE_SIGNS[b.id], width: signW, height: signH });
  const back = lib.flat(0x2a2422, 0.6);

  // Local +Z points out of the facade
  fixture(batch, parts, face.x, 0, face.z, yaw, () => {
    batch.box(classical ? stone : b.id === 'shell_office' ? lib.flat(0x10151b, 0.25, 0.5) : b.id === 'girls_bar' ? lib.lacquer(VELVET.plum) : accent, 0, fasciaY, 0.3, face.length + 1, fasciaH, 0.62);
    batch.box(back, 0, fasciaY, 0.65, signW + 0.24, signH + 0.18, 0.12);
    batch.add(sign, new THREE.PlaneGeometry(signW, signH), 0, fasciaY, 0.722, { keepUv: true, cast: false });
    const doorway = b.id === 'bank' ? 5 : 3.6;
    if (classical) {
      // Engaged columns and a stepped pediment flank the grand doorway
      const top = fasciaY - fasciaH / 2;
      const offsets = b.id === 'bank' ? [4.1, 11.5, 19.2] : [3.7, 9, 14.6];
      for (const s of [-1, 1]) for (const o of offsets) {
        batch.cyl(stone, s * o, top / 2, 0.55, 0.42, 0.5, top, 16);
        batch.box(stone, s * o, 0.2, 0.55, 1.2, 0.4, 0.9);
        batch.box(stone, s * o, top - 0.15, 0.55, 1.2, 0.3, 0.9);
      }
      const ph = b.height + 0.9;
      batch.box(stone, 0, ph, 0.2, face.length * 0.44, 0.7, 1.2);
      batch.box(stone, 0, ph + 0.65, 0.2, face.length * 0.27, 0.6, 1.2);
      if (b.id === 'bank') {
        batch.add(lib.gold(), new THREE.CylinderGeometry(0.95, 0.95, 0.2, 28), 0, ph + 0.4, 0.86, { rx: Math.PI / 2 });
        batch.box(lib.flat(0x6b4a12, 0.6), 0, ph + 0.4, 0.99, 0.18, 1.2, 0.05);
      } else {
        for (const s of [-1, 1]) batch.add(
          lib.canvas(`gallery-banner:${s}`, 128, 320, (ctx, w, h) => {
            ctx.fillStyle = s < 0 ? '#9b2c2c' : '#1f4e79';
            ctx.fillRect(0, 0, w, h);
            ctx.fillStyle = '#ffd98a';
            ctx.beginPath();
            ctx.arc(w / 2, h * 0.34, 40, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#fff6e4';
            ctx.textAlign = 'center';
            ctx.font = '700 30px "Hiragino Mincho ProN", serif';
            ['湾', 'の', '名', '画', '展'].forEach((c, i) => ctx.fillText(c, w / 2, h * 0.58 + i * 30 - 8));
          }, 0.15),
          new THREE.PlaneGeometry(1.5, 3.4), s * 6.35, 2.9, 0.42, { keepUv: true }
        );
      }
    } else if (b.id === 'girls_bar') {
      dressVelvetFront(lib, batch, parts, b, face.length, fasciaY, fasciaH, signW, signH);
    } else if (b.id === 'shell_office' || b.id === 'laundromat') {
      // Slim cantilevered canopy with a light strip
      const glow = lib.emissive(b.accentColor, 2.2);
      batch.box(lib.flat(0x141a21, 0.3, 0.5), 0, 3.0, 1.0, doorway + 2.4, 0.14, 1.9);
      batch.box(glow, 0, 3.0, 1.97, doorway + 2.4, 0.07, 0.04, { cast: false });
      for (const s of [-1, 1]) batch.box(glow, s * (face.length / 2 + 0.42), b.height / 2, 0.5, 0.07, b.height - 0.6, 0.07, { cast: false });
      if (b.id === 'laundromat') {
        batch.box(glow, 0, fasciaY - fasciaH / 2 - 0.08, 0.66, face.length + 0.8, 0.07, 0.07, { cast: false });
        batch.box(glow, 0, fasciaY + fasciaH / 2 + 0.06, 0.66, face.length + 0.8, 0.07, 0.07, { cast: false });
        // Rooftop washing-machine sign
        parts.box(0xf4f8fa, 0, b.height + 2.1, -0.6, 2.6, 2.8, 0.7);
        parts.box(0x0f2b36, 0, b.height + 3.15, -0.24, 2.3, 0.44, 0.04);
        batch.add(lib.emissive(0x22e6ff, 1.8), new THREE.TorusGeometry(0.84, 0.09, 10, 36), 0, b.height + 1.75, -0.2, { cast: false });
        parts.cyl(0x0b3c4a, 0, b.height + 1.75, -0.26, 0.78, 0.78, 0.08, 32, { rx: Math.PI / 2 });
      }
    } else {
      const stripes = 9;
      const w = doorway + 1.8;
      for (let i = 0; i < stripes; i++) {
        const geo = new THREE.BoxGeometry(w / stripes, 0.06, 1.7);
        geo.rotateX(0.32);
        batch.add(i % 2 ? lib.flat(0xfff6e4, 0.9) : accent, geo, (i - (stripes - 1) / 2) * (w / stripes), 2.98, 1.15);
        // Scalloped valance
        batch.box(i % 2 ? lib.flat(0xfff6e4, 0.9) : accent, (i - (stripes - 1) / 2) * (w / stripes), 2.62 - (i % 2) * 0.03, 1.96, w / stripes, 0.24, 0.03);
      }
      batch.box(lib.emissive(0xffb765, 2.1), 0, 2.76, 1.82, w - 0.2, 0.05, 0.06, { cast: false });
      if (b.id === 'pharmacy') for (const s of [-1, 1]) {
        // Illuminated pharmacy cross
        const cross = lib.emissive(0x2fe08a, 1.6);
        batch.box(cross, s * (face.length / 2 - 1), fasciaY, 0.72, 1.0, 0.32, 0.14, { cast: false });
        batch.box(cross, s * (face.length / 2 - 1), fasciaY, 0.73, 0.32, 1.0, 0.14, { cast: false });
      }
    }
    // Warm strip tucked under the fascia washes the glazing, with its glow on the signboard
    batch.box(lib.emissive(0xffc27a, 1.9), 0, fasciaY - fasciaH / 2 - 0.03, 0.5, face.length - 1.4, 0.05, 0.1, { cast: false });
    for (const s of [-1, 1]) {
      // Gooseneck sign lamps
      const lx = s * signW * 0.3;
      batch.box(back, lx, fasciaY + signH / 2 + 0.32, 0.95, 0.05, 0.05, 0.7);
      batch.cyl(back, lx, fasciaY + signH / 2 + 0.24, 1.28, 0.05, 0.17, 0.16, 12);
      batch.cyl(lib.emissive(0xffdfa8, 2.4), lx, fasciaY + signH / 2 + 0.15, 1.28, 0.13, 0.13, 0.02, 12, { cast: false });
    }
    // Door mat
    batch.ground(lib.overlay(lib.flat(0x574436, 1), 2), -doorway / 2 + 0.3, doorway / 2 - 0.3, 0.4, 1.7, WALK_Y + 0.016);
  });

  // The street behind sees the building's back: give it a sign and service door too
  const rearDir = OPPOSITE[dir];
  const rear = facade(b.bounds, rearDir);
  fixture(batch, parts, rear.x, 0, rear.z, DIR_YAW[rearDir], () => {
    const w = signW * 0.72;
    const h = signH * 0.8;
    const y = Math.min(b.height - 0.85, 4.6);
    batch.box(back, 0, y, 0.36, w + 0.2, h + 0.16, 0.12);
    batch.add(lib.sign(b.displaySign, { ...ENTERABLE_SIGNS[b.id], width: w, height: h }), new THREE.PlaneGeometry(w, h), 0, y, 0.43, { keepUv: true, cast: false });
    // Awning-height security light; stores with a real service door get theirs from the door itself
    if (b.backDoor?.facing === rearDir) return;
    const dx = -rear.length * 0.36;
    parts.box(0x5c6670, dx, 1.15, 0.3, 1.2, 2.2, 0.1);
    parts.box(0xc9d2d8, dx + 0.42, 1.1, 0.37, 0.06, 0.2, 0.05);
    batch.box(lib.emissive(0xffdf9b, 1.4), dx, 2.55, 0.36, 0.4, 0.14, 0.16, { cast: false });
  });
}

/** Adobe cottage front: lintels over the porch and garage, vigas, porch lamps and a name board. */
function buildHomeFacade(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, b: EnterableBuildingSpec, wall: THREE.Material, wood: THREE.Material): void {
  const z = b.bounds.maxZ;
  for (const [x0, x1, y] of [[-8, -4, 3.15], [4, 12, 3.85]] as const) {
    batch.box(wall, (x0 + x1) / 2, (y + b.height) / 2, z, x1 - x0, b.height - y, 0.5);
    batch.box(wood, (x0 + x1) / 2, y + 0.08, z, x1 - x0 + 0.5, 0.3, 0.66);
    for (const x of [x0, x1]) batch.box(wood, x + (x === x0 ? 0.08 : -0.08), y / 2, z, 0.24, y, 0.62);
  }
  for (let i = 0; i < 14; i++) batch.cyl(wood, b.bounds.minX + 1 + i * 2, b.height - 0.35, z + 0.7, 0.13, 0.13, 1.1, 8, { rx: Math.PI / 2 });
  // Porch slab, steps of terracotta and hanging sign
  batch.ground(lib.overlay(lib.surface('tile', 0xc9835a, 0.9)), -9.4, -2.6, z, z + 3, WALK_Y + 0.01);
  batch.box(wood, -6, 3.0, z + 1.5, 7, 0.12, 3.1);
  for (const x of [-9.2, -2.8]) batch.box(wood, x, 1.5, z + 2.8, 0.18, 3.0, 0.18);
  const style: SignStyle = { ...ENTERABLE_SIGNS.home_house, width: 3.2, height: 0.62 };
  parts.box(0x4c3322, -6, 2.62, z + 3.02, 3.34, 0.74, 0.08);
  wallSign(lib, batch, 'HOME SWEET HIDEOUT', style, -6, 2.62, z + 3.07, 0);
  const lamp = lib.emissive(0xffc977, 1.8);
  for (const x of [-8.6, -3.4, 3.3, 12.8]) {
    parts.box(0x23272c, x, 2.62, z + 0.32, 0.18, 0.06, 0.2);
    batch.box(lamp, x, 2.42, z + 0.36, 0.15, 0.3, 0.15, { cast: false });
    parts.box(0x23272c, x, 2.24, z + 0.36, 0.2, 0.05, 0.2);
  }
  // Rocking chair and chilli ristra by the door
  parts.box(0x8a6238, -3.2, 0.55, z + 1.7, 0.7, 0.06, 0.66);
  parts.box(0x8a6238, -3.2, 0.95, z + 1.4, 0.7, 0.8, 0.06, { rx: -0.2 });
  for (const s of [-1, 1]) parts.box(0x6b4630, -3.2 + s * 0.32, 0.3, z + 1.65, 0.05, 0.5, 0.7);
  for (let i = 0; i < 12; i++) parts.cyl(0xc0281e, -8.4 + Math.sin(i * 2.1) * 0.07, 2.2 - i * 0.075, z + 0.36 + Math.cos(i * 2.1) * 0.05, 0.035, 0.012, 0.16, 6, { rz: Math.sin(i * 2.1) * 0.6 });
}

function addRooftopKit(lib: MaterialLibrary, batch: GeometryBatch, b: Rect, y: number, rnd: Rng, count: number): void {
  const metal = lib.flat(0xc3c8cb, 0.55, 0.4);
  const dark = lib.flat(0x4c5359, 0.6, 0.4);
  const w = b.maxX - b.minX;
  const d = b.maxZ - b.minZ;
  for (let i = 0; i < count; i++) {
    const x = b.minX + w * (0.18 + (0.64 * (i + rnd() * 0.5)) / Math.max(1, count - 0.5));
    const z = b.minZ + d * (0.25 + rnd() * 0.45);
    batch.box(metal, x, y + 0.5, z, 1.9, 1, 1.4);
    batch.cyl(dark, x, y + 1.03, z, 0.5, 0.5, 0.1, 14);
    for (let k = 0; k < 4; k++) batch.box(dark, x, y + 0.22 + k * 0.18, z + 0.71, 1.6, 0.06, 0.04);
    batch.box(metal, x + 1.5, y + 0.12, z, 1.4, 0.24, 0.4);
  }
  batch.cyl(metal, b.minX + w * 0.86, y + 0.5, b.minZ + d * 0.2, 0.16, 0.16, 1, 8);
  batch.cyl(dark, b.minX + w * 0.86, y + 1.05, b.minZ + d * 0.2, 0.26, 0.26, 0.14, 8);
  // Whirlybird vents, a satellite dish, a skylight and conduit runs
  for (let i = 0; i < 2; i++) {
    const vx = b.minX + w * (0.12 + 0.1 * i);
    const vz = b.minZ + d * (0.8 - 0.12 * i);
    batch.cyl(metal, vx, y + 0.24, vz, 0.13, 0.16, 0.48, 10);
    batch.add(metal, new THREE.SphereGeometry(0.24, 10, 7), vx, y + 0.58, vz);
  }
  const dx = b.minX + w * 0.1;
  const dz = b.minZ + d * 0.18;
  batch.cyl(dark, dx, y + 0.45, dz, 0.05, 0.05, 0.9, 8);
  batch.add(metal, new THREE.SphereGeometry(0.62, 18, 8, 0, Math.PI * 2, 0, 0.95), dx + 0.1, y + 0.72, dz + 0.2, { rx: -0.75, rz: 0.3 });
  batch.box(dark, dx + 0.1, y + 1.2, dz + 0.55, 0.05, 0.05, 0.6, { rx: -0.6 });
  const sx = b.minX + w * 0.62;
  const sz = b.minZ + d * 0.82;
  batch.box(metal, sx, y + 0.14, sz, 2.5, 0.28, 1.5);
  batch.box(lib.tintedWindow(0x2a5a6a), sx, y + 0.32, sz, 2.2, 0.1, 1.2, { cast: false });
  batch.box(metal, sx, y + 0.38, sz, 0.06, 0.06, 1.24, { cast: false });
  batch.box(metal, b.minX + w * 0.5, y + 0.1, b.minZ + d * 0.14, w * 0.66, 0.09, 0.09, { cast: false });
  batch.box(metal, b.minX + w * 0.5, y + 0.1, b.minZ + d * 0.17, w * 0.5, 0.06, 0.06, { cast: false });
}


/* ------------------------------------------------------------------ */
/* Decorative buildings                                                */
/* ------------------------------------------------------------------ */

const DECOR_FACING: Record<string, Dir> = {
  police_precinct: 'W',
  palm_towers: 'E',
  west_apts: 'E',
  west_diner: 'E',
  harbor_hotel: 'W',
  alley_shops_c: 'N',
  east_auto: 'N',
  dock_warehouse: 'N',
  west_mid_cafe: 'E',
  west_south_condo: 'E',
  mid_clinic: 'E',
  mid_market_b: 'E',
  east_boutique: 'E',
  east_tower_n: 'W',
  harbor_lofts: 'W',
  west_beach_lounge: 'N',
  east_beach_club: 'N'
};

const DECOR_SIGNS: Record<string, Omit<SignStyle, 'width' | 'height'>> = {
  police_precinct: { background: '#14316f', color: '#ffffff', border: '#dfe8ff', emissive: 0.9 },
  palm_towers: { background: '#7a2f2a', color: '#ffe7bd', font: 'script', border: '#f0b060', emissive: 0.6 },
  west_apts: { background: '#8c3f2d', color: '#ffeccc', border: '#f3b98a', emissive: 0.5 },
  west_diner: { background: '#c52f35', color: '#fff3d0', glow: '#ffbd3d', border: '#ffe08a', font: 'script', emissive: 1.1 },
  mid_office_nw: { background: '#12325f', color: '#ffffff', border: '#7fb0ff', emissive: 0.8 },
  mid_shops_s: { background: '#b8560a', color: '#fff3d0', border: '#ffd08a', emissive: 0.8 },
  alley_shops_c: { background: '#3a0d2c', color: '#ffd1ea', glow: '#ff3da0', border: '#ff7ac4', emissive: 1.25 },
  uptown_plaza_c: { background: '#075e56', color: '#e6fffb', border: '#5fe0d3', font: 'serif', emissive: 0.8 },
  harbor_hotel: { background: '#07504f', color: '#e8fffb', glow: '#29d3c8', border: '#7ff0e4', font: 'serif', emissive: 1 },
  north_east_condo: { background: '#7a3a0c', color: '#ffe9c8', border: '#e8a45c', font: 'serif', emissive: 0.5 },
  east_auto: { background: '#22303d', color: '#ffb454', border: '#e07a24', emissive: 0.7 },
  dock_warehouse: { background: '#1d4d36', color: '#eaf7ee', border: '#c3dccb', emissive: 0.5 },
  west_mid_cafe: { background: '#4a0f22', color: '#ffe3ea', glow: '#ff4d7d', border: '#ff9ab4', font: 'script', emissive: 1.2 },
  west_south_condo: { background: '#0a3a5c', color: '#e6f6ff', border: '#7cc8f5', font: 'serif', emissive: 0.7 },
  nw_bodega: { background: '#0d3d1f', color: '#eaffef', glow: '#35e07a', border: '#ffd84a', emissive: 1.2 },
  mid_clinic: { background: '#0b3350', color: '#e8f8ff', glow: '#38bdf8', border: '#9fe0ff', emissive: 1 },
  mid_market_b: { background: '#24093a', color: '#f3dcff', glow: '#b44dff', border: '#d9a0ff', emissive: 1.3 },
  midtown_cinema: { background: '#2a0a10', color: '#fff0c8', glow: '#ff9a1f', border: '#ffd06a', emissive: 1.4 },
  south_arcade_annex: { background: '#3a0a2a', color: '#ffe0f2', glow: '#ff4db0', border: '#ff9ad4', emissive: 1.2 },
  downtown_bistro: { background: '#45160a', color: '#ffe9d0', glow: '#ff7a2f', border: '#ffb98a', font: 'script', emissive: 1.1 },
  gallery_bistro: { background: '#3a2410', color: '#ffeccc', border: '#d8a868', font: 'serif', emissive: 0.7 },
  east_boutique: { background: '#3d0a26', color: '#ffe6f3', glow: '#ff4d9d', border: '#ffb0d6', font: 'serif', emissive: 1.1 },
  east_tower_n: { background: '#06303c', color: '#dffaff', glow: '#22d3ee', border: '#8cecff', emissive: 1.1 },
  harbor_lofts: { background: '#1c1a4a', color: '#e9e8ff', border: '#9a94ff', emissive: 0.7 },
  west_beach_lounge: { background: '#06403a', color: '#dcfff8', glow: '#2dd4bf', border: '#8ff5e6', font: 'script', emissive: 1.3 },
  east_beach_club: { background: '#4a1d06', color: '#ffeed2', glow: '#ff8a2a', border: '#ffc27a', font: 'script', emissive: 1.3 }
};
const BALCONIES: ReadonlySet<string> = new Set(['palm_towers', 'harbor_hotel', 'north_east_condo', 'west_apts', 'west_south_condo', 'harbor_lofts']);

function buildDecorative(lib: MaterialLibrary, batch: GeometryBatch, b: DecorativeBuildingSpec, rnd: Rng): void {
  if (b.isCasinoFacade) {
    buildCasinoFacade(lib, batch, b);
    return;
  }
  const { minX, maxX, minZ, maxZ } = b.bounds;
  const w = maxX - minX;
  const d = maxZ - minZ;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const h = b.height;
  const wall = wallSurface(lib, b.id, b.wallColor);
  const accent = lib.flat(b.accentColor, 0.65);
  const roof = lib.surface('stucco', b.roofColor, 0.95);
  const frame = lib.flat(0xf6eee0, 0.6);
  const glass = lib.tintedWindow();
  const strip = lib.emissive(0xffb765, 1.9);
  const lit = lib.emissive(0xffcf8a, 0.55);
  // Rooms come on after dark: mostly warm lamps, a few cool screens
  const rooms = [lib.roomWindow(0xffbd6a, 1.5), lib.roomWindow(0xffbd6a, 1.5), lib.roomWindow(0x8fc6ff, 0.95)];
  const dir = DECOR_FACING[b.id] ?? 'S';

  batch.box(wall, cx, h / 2, cz, w, h, d);
  batch.box(accent, cx, 0.4, cz, w + 0.1, 0.8, d + 0.1);
  batch.box(roof, cx, h + 0.12, cz, w + 0.7, 0.26, d + 0.7);
  for (const s of [-1, 1]) {
    batch.box(wall, cx, h + 0.6, cz + s * (d / 2 - 0.1), w + 0.2, 0.75, 0.3);
    batch.box(wall, cx + s * (w / 2 - 0.05), h + 0.6, cz, 0.3, 0.75, d);
    batch.box(accent, cx, h + 1.0, cz + s * (d / 2 - 0.1), w + 0.4, 0.12, 0.45);
    batch.box(accent, cx + s * (w / 2 - 0.05), h + 1.0, cz, 0.45, 0.12, d);
  }
  addRooftopKit(lib, batch, b.bounds, h + 0.24, rnd, Math.max(2, Math.round((w * d) / 170)));

  const floors = Math.max(1, Math.floor((h - 0.8) / 3.1));
  const floorH = (h - 0.6) / floors;
  const balconies = BALCONIES.has(b.id);
  for (const side of ['N', 'S', 'E', 'W'] as Dir[]) {
    const f = facade(b.bounds, side);
    const v = DIR_VEC[side];
    const yaw = DIR_YAW[side];
    const n = Math.max(2, Math.floor(f.length / 4));
    for (let fl = 0; fl < floors; fl++) {
      const y = 0.6 + fl * floorH + floorH * 0.52;
      if (fl > 0) batch.box(accent, f.x + v.x * 0.03, 0.6 + fl * floorH - 0.02, f.z + v.z * 0.03, f.length, 0.12, 0.14, { ry: yaw });
      for (let i = 0; i < n; i++) {
        const o = (i + 0.5) / n - 0.5;
        if (side === dir && fl === 0 && Math.abs(o * f.length) < 2.6) continue;
        const x = f.x + (v.x === 0 ? o * f.length : 0);
        const z = f.z + (v.x === 0 ? 0 : o * f.length);
        const ww = Math.min(2, (f.length / n) * 0.62);
        const wh = floorH * 0.5;
        // Deep casing round a pane that sits back almost flush with the wall
        const pick = rnd();
        const pane = pick > 0.84 ? lit : pick > 0.42 ? rooms[Math.floor((pick - 0.42) * 300) % 3] : glass;
        batch.at(x, y, z, yaw, () => {
          batch.box(pane, 0, 0, 0.02, ww, wh, 0.05, { cast: false });
          for (const s of [-1, 1]) {
            batch.box(frame, s * (ww / 2 + 0.06), 0, 0.09, 0.13, wh + 0.26, 0.22, { cast: false });
            batch.box(frame, 0, s * (wh / 2 + 0.06), 0.09, ww + 0.02, 0.13, 0.22, { cast: false });
          }
          batch.box(frame, 0, -wh / 2 - 0.13, 0.17, ww + 0.42, 0.09, 0.36);
          batch.box(frame, 0, 0, 0.06, 0.06, wh, 0.08, { cast: false });
          batch.box(frame, 0, wh * 0.2, 0.06, ww, 0.05, 0.08, { cast: false });
        });
        if (balconies && fl > 0) {
          const by = 0.6 + fl * floorH;
          batch.box(wall, x + v.x * 0.55, by, z + v.z * 0.55, ww + 0.7, 0.14, 1.1, { ry: yaw });
          batch.box(accent, x + v.x * 1.06, by + 0.85, z + v.z * 1.06, ww + 0.7, 0.08, 0.08, { ry: yaw });
          for (let k = 0; k < 6; k++) {
            const bo = (k / 5 - 0.5) * (ww + 0.6);
            batch.box(accent, x + v.x * 1.06 + (v.x === 0 ? bo : 0), by + 0.45, z + v.z * 1.06 + (v.x === 0 ? 0 : bo), 0.05, 0.8, 0.05, { ry: yaw, cast: false });
          }
        } else if (fl === 0 && !b.isPolicePrecinct) {
          const geo = new THREE.BoxGeometry(ww + 0.5, 0.07, 1.0);
          geo.rotateX(0.42);
          batch.add(i % 2 ? accent : frame, geo, x + v.x * 0.5, y + wh / 2 + 0.32, z + v.z * 0.5, { ry: yaw });
          if (side === dir) batch.box(strip, x + v.x * 0.86, y + wh / 2 + 0.1, z + v.z * 0.86, ww + 0.4, 0.04, 0.05, { ry: yaw, cast: false });
        }
      }
    }
  }

  // Neon outlines the roof of every venue whose sign is neon too
  if (DECOR_SIGNS[b.id]?.glow) {
    const tube = lib.neon(new THREE.Color(DECOR_SIGNS[b.id].glow).getHex(), 2.8, 0.7);
    for (const s of [-1, 1]) {
      batch.box(tube, cx, h + 0.3, cz + s * (d / 2 + 0.38), w + 0.76, 0.08, 0.08, { cast: false });
      batch.box(tube, cx + s * (w / 2 + 0.38), h + 0.3, cz, 0.08, 0.08, d + 0.76, { cast: false });
    }
  }
  if (b.id === 'midtown_cinema') buildCinemaMarquee(lib, batch, b);

  // Entrance and signage on the street side
  const f = facade(b.bounds, dir);
  const v = DIR_VEC[dir];
  const yaw = DIR_YAW[dir];
  const dark = lib.flat(0x2b2f36, 0.4, 0.3);
  if (b.id === 'east_auto' || b.id === 'dock_warehouse') {
    batch.box(dark, f.x + v.x * 0.05, 1.7, f.z + v.z * 0.05, 5, 3.4, 0.2, { ry: yaw });
    for (let i = 0; i < 7; i++) batch.box(lib.flat(0xaeb7bd, 0.5, 0.5), f.x + v.x * 0.14, 0.3 + i * 0.46, f.z + v.z * 0.14, 4.6, 0.38, 0.1, { ry: yaw });
  } else {
    batch.box(frame, f.x + v.x * 0.05, 1.45, f.z + v.z * 0.05, 3.4, 2.9, 0.2, { ry: yaw });
    batch.box(glass, f.x + v.x * 0.14, 1.35, f.z + v.z * 0.14, 2.9, 2.6, 0.1, { ry: yaw });
    batch.box(frame, f.x + v.x * 0.2, 1.35, f.z + v.z * 0.2, 0.08, 2.6, 0.06, { ry: yaw });
    batch.box(accent, f.x + v.x * 0.9, 3.05, f.z + v.z * 0.9, 4.6, 0.22, 1.8, { ry: yaw });
    batch.box(strip, f.x + v.x * 1.7, 2.92, f.z + v.z * 1.7, 4.3, 0.05, 0.08, { ry: yaw, cast: false });
  }
  if (b.sign) {
    const low = h < 8;
    const sw = Math.min(f.length * 0.62, 12);
    const sh = low ? 1.7 : 1.9;
    const sy = low ? h + 1.75 : h - 1.15;
    const off = low ? -0.3 : 0.3;
    const x = f.x + v.x * off;
    const z = f.z + v.z * off;
    batch.box(dark, x, sy, z, sw + 0.3, sh + 0.24, 0.24, { ry: yaw });
    const mat = lib.sign(b.sign, { ...DECOR_SIGNS[b.id], width: sw, height: sh });
    batch.add(mat, new THREE.PlaneGeometry(sw, sh), x + v.x * 0.13, sy, z + v.z * 0.13, { ry: yaw, keepUv: true, cast: false });
    if (low) {
      batch.add(mat, new THREE.PlaneGeometry(sw, sh), x - v.x * 0.13, sy, z - v.z * 0.13, { ry: yaw + Math.PI, keepUv: true, cast: false });
      for (const s of [-1, 1]) batch.box(dark, x + (v.x === 0 ? s * sw * 0.36 : 0), h + 0.6, z + (v.x === 0 ? 0 : s * sw * 0.36), 0.16, 1.2, 0.16);
    }
  }
}

/* ------------------------------------------------------------------ */
/* Street furniture, beach, horizon                                    */
/* ------------------------------------------------------------------ */

/** Kerb cuts, ironwork and repairs that make the streets look used. Purely visual. */
function buildStreetDetail(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, rnd: Rng): void {
  const ramp = lib.surface('concrete', 0xc9beae, 0.95);
  const tactile = lib.overlay(lib.flat(0xe9a92a, 0.8), 3);
  const patch = lib.overlay(lib.surface('asphalt', 0x8d8884, 0.9), 1);
  const cover = lib.overlay(
    lib.canvas('manhole', 256, 256, (ctx, w, h) => {
      ctx.fillStyle = '#3b3a3a';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#6d6a67';
      ctx.lineWidth = 7;
      for (const r of [118, 96]) {
        ctx.beginPath();
        ctx.arc(w / 2, h / 2, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = '#6d6a67';
      for (let i = 0; i < 9; i++) for (let k = 0; k < 9; k++) {
        const x = 40 + i * 22;
        const y = 40 + k * 22;
        if (Math.hypot(x - w / 2, y - h / 2) < 86) ctx.fillRect(x - 5 + (k % 2) * 5, y - 5, 11, 9);
      }
      ctx.font = '700 20px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#2a2929';
      ctx.fillRect(54, 116, 148, 26);
      ctx.fillStyle = '#8b8783';
      ctx.fillText('PALM BAY', w / 2, 136);
    }),
    2
  );
  const roads = CITY_LAYOUT.roads;
  for (const r of roads) {
    const ns = r.orientation === 'NS';
    const at = (across: number, along: number): [number, number] => (ns ? [across, along] : [along, across]);
    const c0 = ns ? r.minX : r.minZ;
    const c1 = ns ? r.maxX : r.maxZ;
    const a0 = ns ? r.minZ : WB.minX;
    const a1 = ns ? r.maxZ : WB.maxX;
    for (const o of roads) {
      if (o.orientation === r.orientation || o.maxX <= r.minX || o.minX >= r.maxX || o.maxZ <= r.minZ || o.minZ >= r.maxZ) continue;
      for (const sign of [-1, 1]) {
        const edge = ns ? (sign > 0 ? o.maxZ : o.minZ) : sign > 0 ? o.maxX : o.minX;
        const along = edge + sign * 2.2;
        if (along < a0 + 3 || along > a1 - 3) continue;
        for (const side of [-1, 1]) {
          const kerb = side < 0 ? c0 : c1;
          const [px, pz] = at(kerb + side * 0.75, along);
          if (isRoad(px, pz)) continue;
          // Concrete apron spilling into the gutter, then a dimpled warning pad on the pavement
          const geo = new THREE.BoxGeometry(ns ? 0.7 : 2.1, 0.02, ns ? 2.1 : 0.7);
          const [gx, gz] = at(kerb - side * 0.3, along);
          batch.add(ramp, geo, gx, 0.0, gz, ns ? { rz: side * 0.17, cast: false } : { rx: -side * 0.17, cast: false });
          const [w, d] = ns ? [0.8, 1.9] : [1.9, 0.8];
          const [tx, tz] = at(kerb + side * 0.72, along);
          batch.ground(tactile, tx - w / 2, tx + w / 2, tz - d / 2, tz + d / 2, WALK_Y + 0.012);
          for (let i = 0; i < 4; i++) for (let k = 0; k < 9; k++) {
            const [bx, bz] = at(tx * (ns ? 1 : 0) + tz * (ns ? 0 : 1) + (i - 1.5) * 0.19, along + (k - 4) * 0.2);
            parts.cyl(0xd8981c, bx, WALK_Y + 0.02, bz, 0.03, 0.045, 0.016, 6);
          }
        }
      }
    }
    // Ironwork, gutter drains and square repairs along the carriageway
    for (let a = a0 + 18; a < a1 - 8; a += 31 + rnd() * 16) {
      const lane = c0 + (c1 - c0) * (rnd() > 0.5 ? 0.3 : 0.7);
      const disc = new THREE.CircleGeometry(0.42, 28);
      disc.rotateX(-Math.PI / 2);
      const [mx, mz] = at(lane, a);
      batch.add(cover, disc, mx, ROAD_Y + 0.014, mz, { keepUv: true, cast: false });
      const [gx, gz] = at(c0 + 0.34, a + 7);
      if (!isRoad(at(c0 - 1, a + 7)[0], at(c0 - 1, a + 7)[1])) {
        parts.box(0x2a2c2e, gx, ROAD_Y + 0.004, gz, ns ? 0.42 : 1.1, 0.02, ns ? 1.1 : 0.42);
        for (let k = 0; k < 7; k++) parts.box(0x565b5f, gx + (ns ? 0 : (k - 3) * 0.15), ROAD_Y + 0.016, gz + (ns ? (k - 3) * 0.15 : 0), ns ? 0.4 : 0.05, 0.02, ns ? 0.05 : 0.4);
      }
      const pw = 1.4 + rnd() * 1.6;
      const pl = 2 + rnd() * 4;
      const [qx, qz] = at(c0 + 2.4 + rnd() * (c1 - c0 - 4.8), a + 13);
      batch.ground(patch, qx - (ns ? pw : pl) / 2, qx + (ns ? pw : pl) / 2, qz - (ns ? pl : pw) / 2, qz + (ns ? pl : pw) / 2, ROAD_Y + 0.004);
    }
  }
}

const onBeachBuilding = (x: number, z: number, pad: number): boolean =>
  CITY_LAYOUT.decorativeBuildings.some((b) => inRect(b.bounds, x, z, pad));

/** A nameless little kiosk by the beach road: dark tile, one frosted window and a lamp. Local +Z is the window side. */
function buildTucBooth(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, p: ExteriorPropSpec): void {
  const { x: w, y: h, z: d } = p.size;
  const y = visualGroundY(p.pos.x, p.pos.z);
  fixture(batch, parts, p.pos.x, y, p.pos.z, Math.PI + (p.yaw ?? 0), () => {
    const tile = lib.surface('stucco', 0x4a4540, 0.8);
    const dark = lib.flat(0x24201e, 0.6, 0.1);
    const front = d / 2;
    batch.box(dark, 0, 0.1, 0, w + 0.16, 0.2, d + 0.16);
    batch.box(tile, 0, h / 2, 0, w, h, d);
    batch.box(dark, 0, h + 0.07, 0.12, w + 0.4, 0.16, d + 0.6);
    batch.box(lib.plate(0xb08a50, 0.4), 0, h - 0.03, front + 0.4, w + 0.36, 0.05, 0.04);
    // Recessed window: warm room behind frosted glass, a brass sill and a pass-through drawer
    batch.box(lib.flat(0x14100e, 0.7), 0.35, 1.62, front + 0.004, 1.7, 1.12, 0.02);
    const room = lib.canvas('tuc-window', 768, 480, (ctx, cw, ch) => {
      const g = ctx.createRadialGradient(cw / 2, ch * 0.3, 20, cw / 2, ch * 0.5, cw * 0.62);
      g.addColorStop(0, '#fff1c8');
      g.addColorStop(0.5, '#ffc46a');
      g.addColorStop(1, '#8a4a1a');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, cw, ch);
      // The clerk, no more than a shadow on the glass
      ctx.fillStyle = 'rgba(70,34,14,0.55)';
      ctx.beginPath();
      ctx.arc(cw * 0.5, ch * 0.44, 52, 0, Math.PI * 2);
      ctx.ellipse(cw * 0.5, ch * 0.86, 128, 128, 0, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.1)';
      for (let x = 0; x < cw; x += 24) ctx.fillRect(x, 0, 12, ch);
      ctx.fillStyle = '#20140c';
      ctx.fillRect(0, ch * 0.8, cw, 10);
      for (const x of [0.25, 0.75]) ctx.fillRect(cw * x - 4, 0, 8, ch * 0.8);
      ctx.beginPath();
      ctx.ellipse(cw * 0.5, ch * 0.9, 120, 30, 0, 0, Math.PI * 2);
      ctx.fill();
    }, 1.05);
    batch.add(room, new THREE.PlaneGeometry(1.56, 0.98), 0.35, 1.62, front + 0.018, { keepUv: true, cast: false });
    const brass = lib.plate(0xd0a050, 0.3);
    batch.box(brass, 0.35, 1.03, front + 0.12, 1.84, 0.05, 0.28);
    for (const s of [-1, 1]) batch.box(brass, 0.35 + s * 0.83, 1.62, front + 0.03, 0.05, 1.16, 0.05);
    batch.box(brass, 0.35, 2.2, front + 0.03, 1.71, 0.05, 0.05);
    batch.box(lib.plate(0x9aa0a8, 0.35), 0.35, 0.86, front + 0.03, 0.62, 0.2, 0.06);
    // Steel door for the staff, a camera, and the smallest sign that would do
    batch.box(lib.flat(0x3a3f45, 0.5, 0.4), -1.35, 1.15, front + 0.02, 0.86, 2.0, 0.05);
    batch.cyl(brass, -1.05, 1.1, front + 0.07, 0.03, 0.03, 0.05, 12, { rx: Math.PI / 2 });
    batch.box(dark, 1.72, 2.55, front + 0.16, 0.12, 0.12, 0.26, { rx: 0.25 });
    batch.add(lib.sign('TUC 質屋', { width: 1.2, height: 0.3, background: '#2a211a', color: '#ffdf9e', border: '#8a6a3a', emissive: 0.55 }), new THREE.PlaneGeometry(1.2, 0.3), 0.35, 2.5, front + 0.012, { keepUv: true, cast: false });
    // One warm lamp under the eave and its pool on the paving
    batch.cyl(dark, 0.35, h - 0.12, front + 0.24, 0.05, 0.13, 0.14, 16);
    batch.cyl(lib.neon(0xffc06a, 3.4, 0.9), 0.35, h - 0.2, front + 0.24, 0.1, 0.1, 0.03, 16, { cast: false });
    const pool = new THREE.PlaneGeometry(6.4, 5);
    pool.rotateX(-Math.PI / 2);
    batch.add(lib.streetPool(0xffa850, 0.5), pool, 0.35, 0.05, front + 1.3, { keepUv: true, cast: false, receive: false });
    for (const s of [-1, 1]) {
      parts.cyl(0x5a4a3a, s * (w / 2 - 0.25), 0.34, front + 0.36, 0.2, 0.15, 0.4, 14);
      for (let i = 0; i < 7; i++) parts.box(0x3f6b3c, s * (w / 2 - 0.25) + Math.cos(i) * 0.1, 0.76, front + 0.36 + Math.sin(i) * 0.1, 0.05, 0.56, 0.1, { rx: Math.sin(i) * 0.35, rz: -Math.cos(i) * 0.35 });
    }
  });
}

function buildStreetProps(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, rnd: Rng, halos: number[]): void {
  for (const p of exteriorProps('tuc_booth')) buildTucBooth(lib, batch, parts, p);
  const pole = lib.flat(0x3d4a4a, 0.5, 0.5);
  const lampHead = lib.neon(0xffd08a, 3.6, 0.8);
  const lampPool = lib.streetPool(0xffa850, 0.34);

  const lamp = (x: number, z: number, dx: number, dz: number): void => {
    batch.cyl(pole, x, 3.3, z, 0.08, 0.13, 6.6, 8);
    batch.cyl(pole, x, 0.25, z, 0.19, 0.22, 0.4, 14);
    batch.box(pole, x + dx * 1.1, 6.55, z + dz * 1.1, dx ? 2.3 : 0.09, 0.09, dz ? 2.3 : 0.09);
    batch.box(pole, x + dx * 2.2, 6.5, z + dz * 2.2, dx ? 0.9 : 0.36, 0.14, dz ? 0.9 : 0.36);
    batch.box(lampHead, x + dx * 2.2, 6.41, z + dz * 2.2, dx ? 0.74 : 0.28, 0.05, dz ? 0.74 : 0.28, { cast: false });
    halos.push(x + dx * 2.2, 6.36, z + dz * 2.2);
    const pool = new THREE.PlaneGeometry(12, 12);
    pool.rotateX(-Math.PI / 2);
    batch.add(lampPool, pool, x + dx * 2.6, WALK_Y + 0.035, z + dz * 2.6, { keepUv: true, cast: false, receive: false });
  };
  const signal = (x: number, z: number, dx: number, dz: number): void => {
    // Gantry arm reaching over the approach lanes
    batch.cyl(pole, x, 2.9, z, 0.09, 0.14, 5.8, 10);
    batch.box(pole, x + dx * 2.6, 5.7, z + dz * 2.6, dx ? 5.2 : 0.11, 0.11, dz ? 5.2 : 0.11);
    for (const reach of [2.4, 4.9]) {
      const hx = x + dx * reach;
      const hz = z + dz * reach;
      parts.box(0x20262b, hx, 5.2, hz, 0.36, 0.98, 0.36);
      for (const [i, c] of [[0, 0xff3b30], [1, 0x6b5313], [2, 0x174d2c]] as const) {
        for (const s of [-1, 1]) parts.sphere(c, hx + (dz ? s * 0.18 : 0), 5.5 - i * 0.3, hz + (dx ? s * 0.18 : 0), 0.1, 1, 1, 1, 8);
      }
    }
  };
  for (const { pos, dir } of exteriorProps('lamp')) lamp(pos.x, pos.z, dir?.x ?? 0, dir?.z ?? 0);
  for (const { pos, dir } of exteriorProps('signal')) signal(pos.x, pos.z, dir?.x ?? 0, dir?.z ?? 0);
  const ns = CITY_LAYOUT.roads.filter((r) => r.orientation === 'NS');
  const ew = CITY_LAYOUT.roads.filter((r) => r.orientation === 'EW');
  for (const v of ns) for (const e of ew) {
    // Hydrant and bin on opposite corners
    const hx = v.minX - 1.2;
    const hz = e.maxZ + 2.6;
    parts.cyl(0xd3402f, hx, 0.36, hz, 0.14, 0.17, 0.6, 10);
    parts.sphere(0xd3402f, hx, 0.68, hz, 0.15);
    parts.cyl(0xf1c84b, hx, 0.46, hz, 0.06, 0.06, 0.46, 8, { rz: Math.PI / 2 });
    parts.cyl(0x2f6d5a, v.maxX + 2.4, 0.5, e.minZ - 1.4, 0.26, 0.24, 0.8, 12);
    parts.cyl(0x25483f, v.maxX + 2.4, 0.93, e.minZ - 1.4, 0.28, 0.28, 0.08, 12);
  }

  // Concrete planters with agave and flowers hugging building fronts
  const planter = (x: number, z: number, len: number, alongX: boolean): void => {
    parts.box(0xd8c4a5, x, 0.3, z, alongX ? len : 0.8, 0.5, alongX ? 0.8 : len);
    parts.box(0x6a4a34, x, 0.56, z, alongX ? len - 0.14 : 0.66, 0.04, alongX ? 0.66 : len - 0.14);
    const n = Math.round(len / 0.55);
    for (let i = 0; i < n; i++) {
      const o = ((i + 0.5) / n - 0.5) * (len - 0.3);
      const px = x + (alongX ? o : 0);
      const pz = z + (alongX ? 0 : o);
      const green = [0x5b8f4a, 0x79a552, 0x4a7d57][Math.floor(rnd() * 3)];
      if (rnd() > 0.45) for (let k = 0; k < 6; k++) parts.add(new THREE.ConeGeometry(0.05, 0.55 + rnd() * 0.25, 4), green, px + Math.cos(k) * 0.1, 0.8, pz + Math.sin(k) * 0.1, { rx: Math.sin(k) * 0.55, rz: -Math.cos(k) * 0.55 });
      else {
        parts.sphere(green, px, 0.72, pz, 0.24, 1, 0.8, 1, 8);
        for (let k = 0; k < 4; k++) parts.sphere([0xf0628a, 0xffb43d, 0xfff0e0][Math.floor(rnd() * 3)], px + (rnd() - 0.5) * 0.36, 0.86 + rnd() * 0.08, pz + (rnd() - 0.5) * 0.36, 0.06, 1, 1, 1, 6);
      }
    }
  };
  for (const { pos, size } of exteriorProps('planter')) planter(pos.x, pos.z, Math.max(size.x, size.z), size.x > size.z);

  // Benches facing the sea along the promenade
  const bench = (x: number, z: number, yaw: number): void => {
    parts.at(x, 0, z, yaw, () => {
      for (let k = 0; k < 3; k++) parts.box(0xa9713f, 0, 0.5, -0.16 + k * 0.16, 1.9, 0.05, 0.13);
      parts.box(0xa9713f, 0, 0.82, -0.26, 1.9, 0.3, 0.05, { rx: -0.12 });
      for (const s of [-1, 1]) parts.box(0x3a4146, s * 0.75, 0.28, 0, 0.08, 0.46, 0.5);
    });
  };
  for (const { pos, yaw } of exteriorProps('bench')) bench(pos.x, pos.z, yaw ?? 0);
  // Low posts between promenade and sand, with gaps for the beach stairs
  for (const { pos } of exteriorProps('bollard')) {
    parts.cyl(0xe8dcc6, pos.x, 0.4, pos.z, 0.13, 0.16, 0.7, 16);
    parts.sphere(0xe8dcc6, pos.x, 0.76, pos.z, 0.15, 1, 0.8, 1, 12);
    parts.cyl(0x8d8272, pos.x, 0.64, pos.z, 0.142, 0.142, 0.03, 16);
  }

  // Agave, scrub, boulders and flower beds across lawns and desert lots
  for (let i = 0; i < 620; i++) {
    const x = WB.minX + 3 + rnd() * (WB.maxX - WB.minX - 6);
    const z = WB.minZ + 3 + rnd() * 285;
    const onLawn = LAWNS.some((l) => inRect(l, x, z, -0.8));
    const kind = blockKind(x, z);
    if ((kind === 'pavers' && !onLawn) || isRoad(x, z, SIDEWALK_W) || !isClear(x, z, 1)) continue;
    if (PARKING.some((p) => inRect(p, x, z, 1))) continue;
    if (CITY_LAYOUT.exteriorProps.some((p) => Math.hypot(p.pos.x - x, p.pos.z - z) < 1 + Math.max(p.size.x, p.size.z) / 2)) continue;
    if ([...CITY_LAYOUT.enterableBuildings, ...CITY_LAYOUT.decorativeBuildings].some((b) => inRect(b.bounds, x, z, 5))) continue;
    const pick = rnd();
    if (kind === 'dirt' && !onLawn && pick < 0.3) saguaro(parts, x, z, 0.7 + rnd() * 0.5, rnd);
    else if (pick < 0.55) for (let k = 0; k < 9; k++) parts.add(new THREE.ConeGeometry(0.08, 0.9 + rnd() * 0.3, 4), k % 2 ? 0x6f9a63 : 0x5b8a5e, x + Math.cos(k * 0.7) * 0.2, 0.36, z + Math.sin(k * 0.7) * 0.2, { rx: Math.sin(k * 0.7) * 0.7, rz: -Math.cos(k * 0.7) * 0.7 });
    else if (pick < 0.75) parts.add(new THREE.DodecahedronGeometry(0.3 + rnd() * 0.3), rnd() > 0.5 ? 0xb9805a : 0xcf9a6d, x, 0.16, z, { rx: rnd() * 3, ry: rnd() * 3 });
    else for (let k = 0; k < 5; k++) {
      const px = x + (rnd() - 0.5) * 1.3;
      const pz = z + (rnd() - 0.5) * 1.3;
      parts.sphere(kind === 'dirt' ? 0x93985a : 0x5b8f4a, px, 0.24, pz, 0.34, 1, 0.7, 1, 7);
      parts.sphere([0xf0628a, 0xffb43d, 0xfff0e0, 0xb96ad9][Math.floor(rnd() * 4)], px, 0.47, pz, 0.08, 1, 1, 1, 6);
    }
  }

  // Playable edge: jersey barriers across the boulevards (open at the return gates), rope fence elsewhere
  const barrier = (x: number, z: number, alongX: boolean): void => {
    parts.box(0xe4dccd, x, 0.2, z, alongX ? 3.6 : 0.7, 0.4, alongX ? 0.7 : 3.6);
    parts.box(0xece5d8, x, 0.65, z, alongX ? 3.6 : 0.34, 0.6, alongX ? 0.34 : 3.6);
    for (let i = 0; i < 4; i++) {
      const o = (i - 1.5) * 0.9;
      parts.box(i % 2 ? 0xf3efe6 : 0xe5672c, x + (alongX ? o : 0), 0.72, z + (alongX ? 0 : o), alongX ? 0.9 : 0.37, 0.24, alongX ? 0.37 : 0.9);
    }
  };
  for (const r of ew) for (const s of [-1, 1]) {
    if (s < 0 && r.id === 'midtown_st') continue;
    for (let z = r.minZ - 1; z <= r.maxZ + 1; z += 3.8) barrier(s * (WB.maxX + 0.6), z, false);
  }
  for (let z = WB.minZ; z < SHORE_Z; z += 4) {
    if (ew.some((r) => z > r.minZ - 5 && z < r.maxZ + 2)) continue;
    for (const s of [-1, 1]) {
      const x = s * (WB.maxX + 0.5);
      parts.box(0x8b6b4a, x, 0.55, z, 0.16, 1.1, 0.16);
      parts.box(0xa98662, x, 0.8, z + 2, 0.07, 0.09, 4);
      parts.box(0xa98662, x, 0.45, z + 2, 0.07, 0.09, 4);
    }
  }
  for (let x = 12; x < WB.maxX; x += 4) for (const s of [-1, 1]) {
    parts.box(0x8b6b4a, s * x, 0.55, WB.minZ - 0.5, 0.16, 1.1, 0.16);
    parts.box(0xa98662, s * (x + 2), 0.8, WB.minZ - 0.5, 4, 0.09, 0.07);
    parts.box(0xa98662, s * (x + 2), 0.45, WB.minZ - 0.5, 4, 0.09, 0.07);
  }
}

function saguaro(parts: PartBuilder, x: number, z: number, s: number, rnd: Rng, y = 0): void {
  const g = 0x5f8a50;
  parts.capsule(g, x, y + 1.9 * s, z, 0.3 * s, 3.2 * s);
  for (const d of [-1, 1]) {
    if (rnd() < 0.25) continue;
    const ay = y + (1.5 + rnd() * 0.8) * s;
    parts.capsule(g, x + d * 0.5 * s, ay, z, 0.17 * s, 0.6 * s, { rz: Math.PI / 2 });
    parts.capsule(g, x + d * 0.88 * s, ay + 0.6 * s, z, 0.17 * s, 0.9 * s);
  }
}

/** Jittered stacked strata; `skip` leaves room for highways. */
function mesa(lib: MaterialLibrary, batch: GeometryBatch, x: number, z: number, r: number, h: number, seed: number, rnd: Rng, y0 = -2): void {
  const strata = [0xc9774b, 0xe09a63, 0xb9623e, 0xd98a56];
  let y = y0;
  const layers = 3 + Math.floor(rnd() * 2);
  let radius = r;
  for (let l = 0; l < layers; l++) {
    const lh = (h / layers) * (0.8 + rnd() * 0.4);
    const geo = new THREE.CylinderGeometry(radius * 0.86, radius, lh, 9, 1);
    geo.scale(1.35, 1, 0.8);
    const c = strata[(seed + l) % 4];
    batch.add(lib.material(`mesa:${c}`, () => new THREE.MeshStandardMaterial({ color: c, roughness: 1, flatShading: true })), geo, x, y + lh / 2, z, { ry: rnd() * 0.5 + seed, cast: false });
    y += lh * 0.98;
    radius *= 0.78;
  }
}

function buildDesert(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, rnd: Rng): void {
  // Distant mesas frame the north, east and west horizon
  for (let i = 0; i < 26; i++) {
    const a = Math.PI * (-0.05 + (1.1 * i) / 25);
    const dist = 390 + rnd() * 230;
    const x = Math.cos(a) * dist * 1.12;
    const z = -Math.sin(a) * dist - 10;
    const r = 46 + rnd() * 62;
    if (Math.abs(x) < r * 1.4 + 12) continue;
    mesa(lib, batch, x, z, r, 34 + rnd() * 78, i, rnd);
  }
  // Saguaro, scrub and boulders just outside the bounds
  for (let i = 0; i < 170; i++) {
    const side = Math.floor(rnd() * 3);
    const x = side === 0 ? (rnd() - 0.5) * 560 : (side === 1 ? 1 : -1) * (WB.maxX + 7 + rnd() * 110);
    const z = side === 0 ? WB.minZ - 9 - rnd() * 120 : WB.minZ - 60 + rnd() * 370;
    if (Math.abs(x) < 13 || (Math.abs(x) > WB.maxX && CITY_LAYOUT.roads.some((r) => r.orientation === 'EW' && z > r.minZ - 6 && z < r.maxZ + 6))) continue;
    const s = 0.8 + rnd() * 0.9;
    const kind = rnd();
    if (kind < 0.36) saguaro(parts, x, z, s, rnd);
    else if (kind < 0.68) parts.add(new THREE.DodecahedronGeometry(0.9 * s), rnd() > 0.5 ? 0xb9805a : 0xcf9a6d, x, 0.3 * s, z, { rx: rnd() * 3, ry: rnd() * 3 });
    else for (let k = 0; k < 5; k++) parts.sphere(0x93985a, x + (rnd() - 0.5) * 1.2, 0.25, z + (rnd() - 0.5) * 1.2, 0.45 * s, 1, 0.7, 1, 7);
  }
}

function buildBeach(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, rnd: Rng, halos: number[]): THREE.Group {
  const wood = lib.surface('wood', 0xb98a5c, 0.9);
  const dark = lib.surface('wood', 0x7f5b3d, 0.95);
  // The pier starts at the waterline, where the playable beach ends, and runs out over the bay
  const deck = 0.5;
  const z0 = SHORE_Z + 1;
  batch.box(wood, 0, deck - 0.1, z0 + 29, 11, 0.2, 58);
  const ramp = new THREE.BoxGeometry(11, 0.16, 3.4);
  ramp.rotateX(-0.13);
  batch.add(wood, ramp, 0, 0.2, z0 - 1.6);
  for (let i = 0; i <= 8; i++) {
    const z = z0 + 1 + i * 7;
    for (const s of [-1, 1]) {
      batch.cyl(dark, s * 5, -0.9, z, 0.2, 0.24, 3.4, 8);
      batch.box(dark, s * 5.35, deck + 0.55, z, 0.14, 1.1, 0.14);
      if (i < 8) {
        batch.box(dark, s * 5.35, deck + 1.05, z + 3.5, 0.12, 0.1, 7);
        batch.box(dark, s * 5.35, deck + 0.55, z + 3.5, 0.08, 0.07, 7);
      }
      if (i % 2) {
        batch.cyl(dark, s * 5.35, deck + 2, z, 0.06, 0.08, 4, 8);
        batch.add(lib.emissive(0xffdf9b, 1.9), new THREE.SphereGeometry(0.2, 10, 8), s * 5.35, deck + 4.1, z, { cast: false });
        halos.push(s * 5.35, deck + 4.1, z);
      }
    }
  }
  const px = z0 + 74;
  batch.box(wood, 0, deck - 0.12, px, 46, 0.24, 34);
  for (let x = -21; x <= 21; x += 7) for (let z = px - 15; z <= px + 15; z += 7.5) batch.cyl(dark, x, -0.9, z, 0.24, 0.28, 3.4, 8);
  // Midway kiosks
  for (const [kx, kz, tone] of [[-15, px - 8, 0x1f9c98], [-15, px + 5, 0xe0503c], [17, px - 10, 0xf3b63a]] as const) {
    parts.box(0xf4e3c4, kx, deck + 1.4, kz, 5, 2.8, 4);
    for (let i = 0; i < 8; i++) parts.box(i % 2 ? 0xfdf4e3 : tone, kx - 2.45 + i * 0.7, deck + 3.0, kz, 0.7, 0.16, 5.4);
    parts.add(new THREE.ConeGeometry(3.8, 1.8, 4), tone, kx, deck + 3.9, kz, { ry: Math.PI / 4 });
  }

  // Ferris wheel landmark, tall enough to steer by from Uptown
  const R = 17;
  const hub = deck + R + 3.2;
  const wheel = new THREE.Group();
  wheel.position.set(4, hub, px);
  const wp = new PartBuilder();
  const spokes = 16;
  for (const z of [-1.3, 1.3]) {
    wp.add(new THREE.TorusGeometry(R, 0.2, 6, 56), 0xf6efe2, 0, 0, z);
    wp.add(new THREE.TorusGeometry(R * 0.55, 0.13, 6, 40), 0xf0b429, 0, 0, z);
    for (let i = 0; i < spokes; i++) {
      const a = (i / spokes) * Math.PI * 2;
      wp.box(0xf6efe2, (Math.cos(a) * R) / 2, (Math.sin(a) * R) / 2, z, R, 0.14, 0.14, { rz: a });
    }
  }
  wp.cyl(0xe0503c, 0, 0, 0, 1.2, 1.2, 3.4, 18, { rx: Math.PI / 2 });
  wheel.add(wp.mesh(lib.painted(0.55, 0.1)));
  const bulbs = new GeometryBatch();
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    bulbs.add(lib.emissive(0xfff0c0, 2), new THREE.SphereGeometry(0.2, 6, 5), Math.cos(a) * R, Math.sin(a) * R, 1.55, { cast: false });
    bulbs.add(lib.emissive(0xfff0c0, 2), new THREE.SphereGeometry(0.2, 6, 5), Math.cos(a) * R, Math.sin(a) * R, -1.55, { cast: false });
  }
  bulbs.build(wheel);
  const cabins: THREE.Object3D[] = [];
  const cabinColors = [0xe0503c, 0xf3b63a, 0x1f9c98, 0x3b82c4];
  for (let c = 0; c < 4; c++) {
    const cp = new PartBuilder();
    cp.cyl(cabinColors[c], 0, -2.0, 0, 1.3, 1.0, 1.3, 12);
    cp.add(new THREE.ConeGeometry(1.5, 0.8, 12), cabinColors[c], 0, -0.1, 0);
    for (const s of [-1, 1]) cp.box(0xf6efe2, s * 1.14, -0.95, 0, 0.09, 1.6, 0.09);
    const geo = cp.build();
    for (let k = 0; k < 4; k++) {
      const m = new THREE.Mesh(geo, lib.painted(0.55, 0.1));
      m.castShadow = true;
      const a = ((c + k * 4) / spokes) * Math.PI * 2;
      m.position.set(Math.cos(a) * R, Math.sin(a) * R, 0);
      wheel.add(m);
      cabins.push(m);
    }
  }
  wheel.userData.cabins = cabins;
  for (const s of [-1, 1]) for (const d of [-1, 1]) {
    batch.box(lib.flat(0xf6efe2, 0.6), 4 + s * 4.9, deck + hub * 0.48, px + d * 2.2, 0.5, hub * 1.1, 0.5, { rz: s * 0.46 });
  }

  // Umbrellas, towels and beach balls
  const colors = [0xe0503c, 0xf3b63a, 0x1f9c98, 0x3b82c4, 0xe86a92];
  for (let i = 0; i < 46; i++) {
    const x = -200 + i * 6.7 + rnd() * 4;
    if (Math.abs(x) < 9 || x > DOCK.minX - 4) continue;
    const z = 141 + rnd() * 26;
    if (onBeachBuilding(x, z, 3)) continue;
    const color = colors[i % colors.length];
    parts.cyl(0xf5efe2, x, 1.1, z, 0.035, 0.035, 2.3, 6);
    for (let k = 0; k < 8; k++) {
      const geo = new THREE.ConeGeometry(1.5, 0.6, 3, 1, true, (k / 8) * Math.PI * 2, Math.PI / 4);
      parts.add(geo, k % 2 ? 0xfdf4e3 : color, x, 2.2, z);
    }
    parts.box(colors[(i + 2) % 5], x + 1.4, 0.05, z + 0.3, 0.9, 0.03, 2, { ry: rnd() * 0.5 });
    if (i % 3 === 0) parts.sphere(0xfff3dc, x - 1.4, 0.25, z + 0.8, 0.24);
  }
  // Lifeguard towers, surfboards and volleyball
  for (const tx of [-128, -36, 74]) {
    const tz = 166;
    for (const s of [-1, 1]) for (const d of [-1, 1]) parts.box(0xd9c19a, tx + s * 1.2, 1.1, tz + d * 1.1, 0.16, 2.2, 0.16);
    parts.box(0xe9d6b2, tx, 2.2, tz, 3.2, 0.14, 3);
    parts.box(0xe0503c, tx, 3.2, tz + 0.2, 2.4, 1.9, 2);
    parts.box(0xfdf4e3, tx, 4.25, tz, 3.2, 0.16, 3);
    parts.box(0x24323b, tx, 3.35, tz + 1.21, 1.6, 0.8, 0.05);
    for (let i = 0; i < 3; i++) parts.sphere(colors[i], tx + 3.5 + i * 0.7, 1.05, tz - 2, 0.3, 0.8, 3.6, 0.18);
  }
  for (const nx of [-92, 34]) {
    for (const s of [-1, 1]) parts.cyl(0xf0e4cc, nx + s * 4.5, 1.2, 157, 0.06, 0.06, 2.5, 8);
    for (let i = 0; i < 5; i++) parts.box(0xf7f1e2, nx, 1.4 + i * 0.22, 157, 9, 0.025, 0.025);
    for (let i = 0; i < 19; i++) parts.box(0xf7f1e2, nx - 4.5 + i * 0.5, 1.84, 157, 0.02, 0.9, 0.02);
    for (const s of [-1, 1]) parts.box(0x2f7fc4, nx, 0.035, 157 + s * 7, 9.4, 0.02, 0.1);
  }

  // Dock: crates round the fence van, mooring posts, containers on a barge
  for (const [x, z, s, lift] of [[134.6, 137.4, 1.3, 0], [136.1, 137.2, 1.1, 0], [135, 137.3, 0.9, 1.3], [122.4, 138.8, 1.2, 0], [136.6, 132.8, 1.2, 0], [152, 138, 1.4, 0], [153.6, 137.6, 1.2, 0]] as const) {
    const y = WALK_Y + lift + s / 2;
    batch.box(wood, x, y, z, s, s, s, { ry: rnd() * 0.4 });
    for (const e of [-1, 1]) batch.box(dark, x, y + e * s * 0.44, z, s + 0.05, 0.1, s + 0.05);
  }
  for (let x = DOCK.minX + 6; x < DOCK.maxX; x += 12) parts.cyl(0x3a4146, x, 0.36, DOCK.maxZ - 0.9, 0.2, 0.26, 0.7, 12);
  const hull = (x: number, z: number, yaw: number, len: number, tone: number, fn: () => void): void => {
    parts.at(x, 0, z, yaw, () => {
      const w = len * 0.24;
      parts.box(tone, 0, 0.3, 0, len * 0.72, len * 0.13, w);
      parts.add(new THREE.CylinderGeometry(w / 2, w / 2, len * 0.13, 3), tone, len * 0.41, 0.3, 0, { ry: Math.PI / 2 });
      parts.box(0xf7f1e2, 0, 0.3 + len * 0.065, 0, len * 0.7, 0.08, w * 0.92);
      fn();
    });
  };
  hull(150, 214, 0.3, 44, 0x8c3a2e, () => {
    const tones = [0xd9533c, 0x2f7f86, 0xf2b62c, 0x3b5f8a, 0xe8e1d1];
    for (let i = 0; i < 15; i++) parts.box(tones[(i * 3) % 5], -11 + (i % 5) * 5.4, 4.6 + Math.floor(i / 5) * 2.6, 0, 5.2, 2.5, 7);
    parts.box(0xf4efe4, -15.2, 7, 0, 3, 8, 8);
  });
  for (const [x, z, yaw, tone] of [[-70, 214, 0.5, 0xf7f1e2], [-124, 246, -0.4, 0xe0503c], [58, 226, 2.6, 0x1f9c98], [-168, 216, 0.2, 0x3b82c4]] as const) {
    hull(x, z, yaw, 10, tone, () => {
      parts.cyl(0xd9c19a, 0.4, 6, 0, 0.08, 0.11, 11, 8);
      for (const [w, h, side] of [[3.6, 8.6, -1], [2.6, 6.6, 1]] as const) {
        const sail = new THREE.BufferGeometry();
        sail.setAttribute('position', new THREE.Float32BufferAttribute([0.4, 1.8, 0, 0.4, 1.8 + h, 0, 0.4 + side * w, 1.8, 0, 0.4, 1.8, 0.03, 0.4 + side * w, 1.8, 0.03, 0.4, 1.8 + h, 0.03], 3));
        sail.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(12).fill(0), 2));
        sail.computeVertexNormals();
        parts.add(sail, 0xfff8ea);
      }
    });
  }
  return wheel;
}

/* ------------------------------------------------------------------ */
/* Safehouse surroundings                                              */
/* ------------------------------------------------------------------ */

const HB = HOME_LAYOUT.worldBounds;
/** Sea level as seen from the hillside. */
const VALLEY_Y = -20;

/** Hill profile: level yard, falling away toward the bay to the south and rising everywhere else. */
function homeTerrain(x: number, z: number): number {
  // Level shelf under the house, its yard and the garage wing to the east
  const dx = Math.max(0, x > 0 ? x - 37 : -x - 27);
  const dz = Math.max(0, z > 0 ? z - 21 : -z - 21);
  const d = Math.hypot(dx, dz);
  if (d === 0) return 0;
  const south = clamp01((z / (Math.abs(x) + Math.abs(z) + 1) + 0.12) * 1.7);
  const ripple = Math.sin(x * 0.045) * Math.cos(z * 0.052) + Math.sin(x * 0.021 + z * 0.03);
  const rise = Math.min(1, d / 130) * (30 + ripple * 13) + ripple * Math.min(3, d * 0.06);
  const fall = VALLEY_Y * clamp01(d / 120) + ripple * Math.min(1.6, d * 0.03) * clamp01((190 - d) / 90);
  return rise * (1 - south) + fall * south;
}

function buildHomeGrounds(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, rnd: Rng): void {
  const dirt = lib.surface('dirt', 0xdcb285, 1);
  const asphalt = lib.surface('asphalt', 0xb6b0aa, 0.95);
  const n = 96;
  const terrain = new THREE.PlaneGeometry(2, 2, n, n);
  terrain.rotateX(-Math.PI / 2);
  const pos = terrain.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const spread = (v: number): number => Math.sign(v) * (Math.abs(v) * 70 + Math.pow(Math.abs(v), 3) * 380);
    const x = spread(pos.getX(i));
    const z = spread(pos.getZ(i));
    pos.setXYZ(i, x, homeTerrain(x, z) - 0.02, z);
  }
  terrain.computeVertexNormals();
  batch.add(dirt, terrain, 0, 0, 0, { cast: false });

  // Driveway, then the road winding down to the bay
  const drive = HOME_LAYOUT.roads[0];
  batch.ground(lib.overlay(lib.surface('concrete', 0xd2c6b4, 0.95)), drive.minX, drive.maxX, drive.minZ, HB.maxZ + 3, WALK_Y - 0.004);
  const path = (z: number): number => 8 + Math.sin((z - 21) / 38) * 26 * clamp01((z - 21) / 60);
  const verts: number[] = [];
  const paint: number[] = [];
  const idx: number[] = [];
  const steps = 60;
  for (let i = 0; i <= steps; i++) {
    const z = 20 + i * 3.6;
    const x = path(z);
    const y = Math.max(homeTerrain(x - 4, z), homeTerrain(x + 4, z), homeTerrain(x, z)) + 0.1 + Math.min(0.5, i * 0.05);
    verts.push(x - 4, y, z, x + 4, y, z);
    paint.push(x - 0.14, y + 0.03, z, x + 0.14, y + 0.03, z);
    if (i < steps) idx.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
  }
  for (const [data, mat] of [[verts, lib.overlay(asphalt)], [paint, lib.overlay(lib.flat(0xf2b62c, 0.8), 3)]] as const) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(data, 3));
    geo.setIndex([...idx]);
    geo.computeVertexNormals();
    batch.add(mat, geo, 0, 0, 0, { cast: false });
  }

  // Palm Bay shimmering in the distance: sea, skyline and the pier wheel
  batch.ground(lib.flat(0x2aa3ad, 0.25, 0.2), -900, 900, 262, 1000, VALLEY_Y + 0.9);
  batch.ground(lib.surface('sand', 0xf0d6a6, 1), -900, 900, 246, 264, VALLEY_Y + 1.1);
  const skyline = [lib.roomWindow(0xffbd6a, 1.7), lib.roomWindow(0xff8ad0, 1.5), lib.roomWindow(0x8fc6ff, 1.2)];
  const tones = [0xf2e8d9, 0xe9cfa9, 0xcad3de, 0xe5d3be, 0xf3b98a, 0xbfd8d6];
  for (let i = 0; i < 54; i++) {
    const x = -150 + rnd() * 300;
    const z = 176 + rnd() * 64;
    if (Math.abs(x - path(z)) < 12) continue;
    const h = 7 + Math.pow(rnd(), 2) * 27 * (1 - Math.abs(x) / 230);
    const w = 7 + rnd() * 9;
    parts.box(tones[i % 6], x, VALLEY_Y + h / 2, z, w, h, w * 0.8);
    parts.box(0x6b5a50, x, VALLEY_Y + h + 0.4, z, w + 0.6, 0.8, w * 0.8 + 0.6);
    for (let f = 0; f < Math.floor(h / 3.4); f++) batch.box((f + i) % 3 ? skyline[i % 2] : skyline[2], x, VALLEY_Y + 2.4 + f * 3.4, z - w * 0.4 - 0.06, w * 0.8, 1.2, 0.1, { cast: false });
  }
  parts.add(new THREE.TorusGeometry(15, 0.7, 6, 40), 0xfff3dc, -58, VALLEY_Y + 18, 268);
  for (let i = 0; i < 8; i++) parts.box(0xfff3dc, -58, VALLEY_Y + 18, 268, 30, 0.35, 0.35, { rz: (i * Math.PI) / 8 });
  for (const s of [-1, 1]) parts.box(0xe0503c, -58 + s * 4, VALLEY_Y + 9, 268, 0.8, 20, 0.8, { rz: s * 0.42 });

  // Mesas on the far ridges
  for (let i = 0; i < 13; i++) {
    const a = Math.PI * (-0.14 + (1.28 * i) / 12);
    const dist = 330 + rnd() * 110;
    mesa(lib, batch, Math.cos(a) * dist, -Math.sin(a) * dist, 44 + rnd() * 40, 60 + rnd() * 50, i, rnd, -4);
  }

  // Yard: picket fence, mailbox, stepping stones, cacti and scrub down the slope
  const post = (x: number, z: number, alongX: boolean): void => {
    parts.box(0xf4eadb, x, 0.5, z, alongX ? 0.14 : 0.06, 0.94, alongX ? 0.06 : 0.14);
    parts.add(new THREE.ConeGeometry(0.1, 0.12, 4), 0xf4eadb, x, 1.03, z, { ry: Math.PI / 4 });
  };
  for (let x = HB.minX; x <= HB.maxX; x += 0.62) {
    post(x, HB.minZ - 0.2, true);
    if (x < 3.4 || x > 12.6) post(x, HB.maxZ + 0.2, true);
  }
  for (let z = HB.minZ; z <= HB.maxZ; z += 0.62) for (const x of [HB.minX - 0.2, HB.maxX + 0.2]) post(x, z, false);
  for (const y of [0.34, 0.74]) {
    parts.box(0xf4eadb, (HB.minX + HB.maxX) / 2, y, HB.minZ - 0.2, HB.maxX - HB.minX, 0.07, 0.05);
    for (const x of [HB.minX - 0.2, HB.maxX + 0.2]) parts.box(0xf4eadb, x, y, (HB.minZ + HB.maxZ) / 2, 0.05, 0.07, HB.maxZ - HB.minZ);
    parts.box(0xf4eadb, (HB.minX + 3.4) / 2, y, HB.maxZ + 0.2, 3.4 - HB.minX, 0.07, 0.05);
    parts.box(0xf4eadb, (HB.maxX + 12.6) / 2, y, HB.maxZ + 0.2, HB.maxX - 12.6, 0.07, 0.05);
  }
  for (let i = 0; i < 7; i++) parts.cyl(0xcdb796, -6 + Math.sin(i * 1.3) * 0.5, 0.05, 7.8 + i * 1.5, 0.52, 0.56, 0.08, 9, { ry: i });
  parts.box(0x7a5236, 3, 0.55, 16.4, 0.12, 1.1, 0.12);
  parts.box(0xc4302b, 3, 1.22, 16.4, 0.36, 0.3, 0.6);
  parts.box(0xf2b62c, 3.2, 1.4, 16.2, 0.04, 0.24, 0.12);
  parts.cyl(0x2b3138, -12.6, 0.62, 8.2, 0.42, 0.3, 0.5, 16);
  parts.sphere(0xc4302b, -12.6, 0.9, 8.2, 0.43, 1, 0.75, 1, 16);
  for (let i = 0; i < 3; i++) parts.cyl(0x2b3138, -12.6 + Math.cos(i * 2.1) * 0.26, 0.25, 8.2 + Math.sin(i * 2.1) * 0.26, 0.02, 0.02, 0.5, 6);
  for (const [x, z, s] of [[-18.5, 6, 1.1], [25.4, -14.2, 1.2], [-17.6, -13, 0.9], [32.4, 17.6, 1]] as const) saguaro(parts, x, z, s, rnd);
  for (let i = 0; i < 260; i++) {
    const a = rnd() * Math.PI * 2;
    const d = 28 + Math.pow(rnd(), 1.6) * 150;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    if (x > -26 && x < 37 && Math.abs(z) < 24) continue;
    if (z > 15 && Math.abs(x - path(z)) < 7) continue;
    const y = homeTerrain(x, z);
    const s = 0.8 + rnd() * 0.9;
    const kind = rnd();
    if (kind < 0.24) saguaro(parts, x, z, s, rnd, y);
    else if (kind < 0.5) parts.add(new THREE.DodecahedronGeometry(0.9 * s), rnd() > 0.5 ? 0xb9805a : 0xcf9a6d, x, y + 0.2, z, { rx: rnd() * 3, ry: rnd() * 3 });
    else for (let k = 0; k < 4; k++) parts.sphere(k % 2 ? 0x93985a : 0x7d8d4f, x + (rnd() - 0.5) * 1.6, y + 0.25, z + (rnd() - 0.5) * 1.6, 0.5 * s, 1, 0.7, 1, 7);
  }
}

/* ------------------------------------------------------------------ */
/* Palms (instanced; crowns re-posed each frame so shadows sway too)    */
/* ------------------------------------------------------------------ */

const PALM_H = 7.2;
const PALM_LEAN = 0.95;

function palmTrunkGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.16, 0.25, PALM_H, 14, 28);
  geo.translate(0, PALM_H / 2, 0);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getY(i) / PALM_H;
    const ring = 1 + (Math.round(t * 28) % 2) * 0.09;
    pos.setX(i, pos.getX(i) * ring + PALM_LEAN * t * t);
    pos.setZ(i, pos.getZ(i) * ring);
  }
  geo.computeVertexNormals();
  return geo;
}

function palmCrownGeometry(): THREE.BufferGeometry {
  const pb = new PartBuilder();
  const fronds = 13;
  const seg = 7;
  for (let f = 0; f < fronds; f++) {
    const inner = f >= 8;
    const len = inner ? 2.3 : 3.2;
    const droop = inner ? 0.5 : 1.75;
    const lift = inner ? 1.25 : 0.7;
    const verts: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= seg; i++) {
      const t = i / seg;
      const w = 0.44 * Math.sin(Math.PI * Math.min(1, t * 0.86 + 0.12)) * (i % 2 ? 1 : 0.8);
      const x = len * t;
      const y = lift * Math.sin(t * 2.1) - droop * t * t;
      verts.push(x, y - w * 0.5, -w, x, y, 0, x, y - w * 0.5, w);
      if (i < seg) {
        const a = i * 3;
        idx.push(a, a + 1, a + 3, a + 1, a + 4, a + 3, a + 1, a + 2, a + 4, a + 2, a + 5, a + 4);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((verts.length / 3) * 2).fill(0), 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    pb.add(geo, [0x5f9a3f, 0x4f8a3c, 0x79ad4a][f % 3], 0, 0, 0, { ry: inner ? (f / 5) * Math.PI * 2 + 0.3 : (f / 8) * Math.PI * 2 });
  }
  for (let i = 0; i < 4; i++) pb.sphere(0x8a5a30, Math.cos(i * 1.6) * 0.24, -0.12, Math.sin(i * 1.6) * 0.24, 0.15, 1, 1, 1, 8);
  return pb.build();
}

interface PalmSpot {
  x: number;
  z: number;
  scale: number;
  yaw: number;
  phase: number;
}
class PalmGrove {
  readonly group = new THREE.Group();
  private readonly crowns: THREE.InstancedMesh;
  private readonly spots: PalmSpot[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();

  constructor(lib: MaterialLibrary, rnd: Rng, places: Array<[number, number]>) {
    for (const [x, z] of places) this.spots.push({ x, z, scale: 0.85 + rnd() * 0.3, yaw: rnd() * Math.PI * 2, phase: rnd() * 10 });
    const n = this.spots.length;
    const trunks = new THREE.InstancedMesh(palmTrunkGeometry(), lib.surface('wood', 0xa9825b, 1), n);
    const leaf = lib.material('palm-leaf', () => new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.8 }));
    this.crowns = new THREE.InstancedMesh(palmCrownGeometry(), leaf, n);
    this.spots.forEach((sp, i) => {
      this.m.compose(this.p.set(sp.x, 0, sp.z), this.q.setFromEuler(this.e.set(0, sp.yaw, 0)), this.s.setScalar(sp.scale));
      trunks.setMatrixAt(i, this.m);
    });
    for (const mesh of [trunks, this.crowns]) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
    this.update(0);
  }

  update(t: number): void {
    this.spots.forEach((sp, i) => {
      const lean = PALM_LEAN * sp.scale;
      this.p.set(sp.x + Math.cos(sp.yaw) * lean, PALM_H * sp.scale, sp.z - Math.sin(sp.yaw) * lean);
      this.e.set(Math.sin(t * 1.1 + sp.phase) * 0.07, sp.yaw + Math.sin(t * 0.7 + sp.phase) * 0.06, Math.cos(t * 0.9 + sp.phase * 1.7) * 0.08);
      this.m.compose(this.p, this.q.setFromEuler(this.e), this.s.setScalar(sp.scale));
      this.crowns.setMatrixAt(i, this.m);
    });
    this.crowns.instanceMatrix.needsUpdate = true;
  }
}

/* ------------------------------------------------------------------ */
/* Ocean                                                               */
/* ------------------------------------------------------------------ */

interface Ocean {
  mesh: THREE.Mesh;
  swash: THREE.Mesh;
  /** Shared by the open water and the swash so surf and wet sand stay in step. */
  time: { value: number };
  setDaylight(d: Daylight): void;
}

const SEA_NOISE = /* glsl */ `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  /** Bubbly lace: thin walls between drifting cells. */
  float lace(vec2 p) {
    float a = noise(p) - 0.5, b = noise(p * 2.3 + 7.7) - 0.5;
    return smoothstep(0.17, 0.02, abs(a)) * 0.75 + smoothstep(0.16, 0.03, abs(b)) * 0.45;
  }`;

/** Streetlamp and pier-lamp halos in one additive draw. */
function createHalos(lib: MaterialLibrary, positions: number[]): THREE.Points {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const mat = lib.material('lamp-halo', () => new THREE.PointsMaterial({
    map: lib.softGlow(), color: 0xffb964, size: 2.3, sizeAttenuation: true, transparent: true, opacity: 0.6,
    depthWrite: false, blending: THREE.AdditiveBlending, fog: false
  }));
  lib.nightGlow(mat, 0.42, 0.95);
  const points = new THREE.Points(geo, mat);
  points.renderOrder = 2;
  return points;
}

function createOcean(lib: MaterialLibrary, sunDir: THREE.Vector3): Ocean {
  const time = { value: 0 };
  const geo = new THREE.PlaneGeometry(1700, 500, 230, 130);
  geo.rotateX(-Math.PI / 2);
  // Concentrate vertices near the shore where the player sees them
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getZ(i) / 500 + 0.5;
    pos.setZ(i, SHORE_Z - 2 + Math.pow(t, 1.9) * 640);
  }
  const material = new THREE.ShaderMaterial({
    transparent: true,
    fog: true,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      uTime: time,
      uNormals: { value: lib.waterNormals() },
      uSun: { value: sunDir.clone() },
      uShallow: { value: new THREE.Color(0x5fe8d6) },
      uMid: { value: new THREE.Color(0x0f9fb2) },
      uDeep: { value: new THREE.Color(0x06466f) },
      uHorizon: { value: new THREE.Color(0xf6cfa0) },
      uZenith: { value: new THREE.Color(0x4a98cf) },
      uGlint: { value: new THREE.Color(1, 0.76, 0.42) },
      uLight: { value: new THREE.Color(1, 1, 1) }
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorld;
      varying vec3 vWave;
      #include <fog_pars_vertex>
      /** Travelling swell; accumulates height (z) and slope (xy). */
      vec3 swell(vec2 p, vec2 dir, float k, float speed, float amp) {
        float a = dot(p, dir) * k + uTime * speed;
        return vec3(cos(a) * amp * k * dir, sin(a) * amp);
      }
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        float s = smoothstep(${(SHORE_Z - 1).toFixed(1)}, ${(SHORE_Z + 24).toFixed(1)}, w.z);
        vec3 v = swell(w.xz, vec2(0.196, -0.981), 0.24, 1.35, 0.16)
               + swell(w.xz, vec2(-0.447, -0.894), 0.41, 1.75, 0.09)
               + swell(w.xz, vec2(0.83, -0.558), 0.17, 1.0, 0.13)
               + swell(w.xz, vec2(-0.93, 0.368), 0.62, 2.1, 0.04);
        vWave = v * s;
        w.y += vWave.z;
        vWorld = w.xyz;
        vec4 mvPosition = viewMatrix * w;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform sampler2D uNormals;
      uniform vec3 uSun, uShallow, uMid, uDeep, uHorizon, uZenith, uGlint, uLight;
      varying vec3 vWorld;
      varying vec3 vWave;
      #include <common>
      #include <fog_pars_fragment>
      ${SEA_NOISE}
      vec2 ripple(vec2 uv) { return texture2D(uNormals, uv).xy * 2.0 - 1.0; }
      void main() {
        vec2 p = vWorld.xz;
        vec3 toCam = cameraPosition - vWorld;
        float dist = length(toCam);
        vec3 V = toCam / dist;
        float off = p.y - ${SHORE_Z.toFixed(1)};

        // Two scrolling normal layers plus a slow broad one that breaks up their repeat
        vec2 n = ripple(p / 11.0 + vec2(0.012, -0.031) * uTime)
               + ripple(vec2(p.y, -p.x) / 4.7 + vec2(-0.045, 0.028) * uTime) * 0.8
               + ripple(p / 47.0 + vec2(-0.004, -0.009) * uTime) * 1.1;
        float calm = 1.0 / (1.0 + dist * 0.011);
        vec3 N = normalize(vec3(n.x * 0.32 * calm - vWave.x, 1.0, n.y * 0.32 * calm - vWave.y));

        float NdV = max(dot(N, V), 0.0);
        float fres = 0.02 + 0.98 * pow(1.0 - NdV, 5.0);
        fres = min(fres, 0.82);

        // Shallow turquoise to deep Pacific blue, brighter where light passes through the crests
        vec3 body = mix(uShallow, uMid, smoothstep(1.0, 30.0, off));
        body = mix(body, uDeep, smoothstep(26.0, 135.0, off));
        body *= 0.62 + 0.18 * noise(p * 0.045 + uTime * 0.03);
        body += uShallow * smoothstep(0.02, 0.34, vWave.z) * 0.22;

        body *= uLight;
        vec3 R = reflect(-V, N);
        R.y = abs(R.y);
        vec3 sky = mix(uHorizon, uZenith, smoothstep(0.02, 0.6, R.y));
        float toSun = max(dot(R, uSun), 0.0);
        sky += uGlint * pow(toSun, 9.0) * 0.55;
        vec3 col = mix(body, sky, fres);

        // Golden sun path: a soft sheet of light with hard, twinkling glints riding on it
        float glint = pow(toSun, 420.0) * 26.0 + pow(toSun, 60.0) * 0.9;
        float twinkle = noise(p * 3.1 + vec2(uTime * 2.3, -uTime * 1.7));
        glint *= mix(1.0, smoothstep(0.45, 0.85, twinkle) * 2.4, clamp(1.0 - dist * 0.004, 0.25, 0.8));
        col += uGlint * glint * (0.25 + fres);

        // Rolling breakers that steepen, whiten and trail lace as they near the sand
        float edge = off - 1.0 - sin(p.x * 0.17 + uTime * 0.5) * 0.6;
        float wobble = noise(vec2(p.x * 0.07, uTime * 0.08)) * 5.0;
        float roll = fract((off + wobble) / 15.0 + uTime * 0.075);
        float near = smoothstep(34.0, 7.0, off) * smoothstep(-0.5, 2.0, edge);
        float crest = smoothstep(0.86, 0.985, roll) * smoothstep(1.0, 0.985, roll);
        float trail = smoothstep(0.35, 0.9, roll) * lace(p * 1.15 + uTime * vec2(0.08, -0.18));
        float broken = smoothstep(0.25, 0.6, noise(p * vec2(0.13, 0.05) + uTime * 0.06));
        float foam = near * (crest * (0.55 + 0.6 * broken) + trail * 0.5 * broken);
        foam += smoothstep(2.6, 0.2, abs(edge)) * (0.35 + 0.75 * lace(p * 1.7 - uTime * vec2(0.1, 0.22)));
        foam += smoothstep(0.3, 0.42, vWave.z) * lace(p * 0.8 + uTime * 0.1) * 0.4 * smoothstep(20.0, 60.0, off);
        foam = clamp(foam, 0.0, 1.0);
        col = mix(col, vec3(0.98, 0.94, 0.88) * mix(uLight, vec3(1.0), 0.12), foam * 0.88);

        float alpha = smoothstep(-0.8, 0.8, edge) * mix(0.58, 0.985, smoothstep(0.0, 20.0, off));
        gl_FragColor = vec4(col, max(max(alpha, fres * smoothstep(-0.8, 0.8, edge)), foam * 0.85));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.y = -0.12;
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;

  // Wet sand and the thin sheet of water running up and draining off it
  const top = SHORE_Z - 13;
  const sheet = new THREE.PlaneGeometry(1640, 16, 1, 16);
  sheet.rotateX(-Math.PI / 2);
  const sp = sheet.getAttribute('position');
  for (let i = 0; i < sp.count; i++) {
    const z = top + 8 + sp.getZ(i);
    sp.setXYZ(i, sp.getX(i), SAND_Y + 0.012 - Math.max(0, z - SHORE_Z) * 0.1, z);
  }
  const wet = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: true,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -10,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      uTime: time,
      uSun: { value: sunDir.clone() },
      uHorizon: material.uniforms.uHorizon,
      uZenith: material.uniforms.uZenith,
      uGlint: material.uniforms.uGlint,
      uLight: material.uniforms.uLight
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      #include <fog_pars_vertex>
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        vec4 mvPosition = viewMatrix * w;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSun, uHorizon, uZenith, uGlint, uLight;
      varying vec3 vWorld;
      #include <common>
      #include <fog_pars_fragment>
      ${SEA_NOISE}
      void main() {
        vec2 p = vWorld.xz;
        float inland = ${SHORE_Z.toFixed(1)} - p.y;
        float local = noise(vec2(p.x * 0.06, 3.0)) * 6.28 + noise(vec2(p.x * 0.35, 9.0)) * 0.9;
        float cycle = uTime * 0.62 + local;
        // Rushes in, lingers, drains back
        float surge = pow(0.5 + 0.5 * sin(cycle), 1.5);
        float jag = (noise(vec2(p.x * 0.9, floor(cycle / 6.2832) * 7.0)) - 0.5) * 1.1;
        float front = 0.4 + surge * 6.4 + jag;
        float limit = 7.6 + (noise(vec2(p.x * 0.4, 1.0)) - 0.5) * 1.6;

        float damp = smoothstep(limit + 1.4, limit - 1.8, inland);
        float film = smoothstep(front, front - 0.7, inland);
        float lip = smoothstep(0.75, 0.05, abs(inland - front + 0.3));
        float suds = lace(p * 1.9 + vec2(0.0, sin(cycle) * 0.8));
        float foam = clamp(lip * (0.6 + suds) + film * suds * 0.5 * smoothstep(-0.6, 0.6, inland), 0.0, 1.0);

        vec3 V = normalize(cameraPosition - vWorld);
        vec3 N = normalize(vec3((noise(p * 2.0 + uTime * 0.5) - 0.5) * 0.05, 1.0, (noise(p * 2.0 - uTime * 0.4 + 5.0) - 0.5) * 0.05));
        float fres = 0.03 + 0.97 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        vec3 R = reflect(-V, N);
        vec3 sheen = mix(uHorizon, uZenith, smoothstep(0.02, 0.6, R.y));
        sheen += uGlint * (pow(max(dot(R, uSun), 0.0), 220.0) * 7.0 + pow(max(dot(R, uSun), 0.0), 18.0) * 0.4);
        vec3 col = mix(vec3(0.2, 0.115, 0.05), vec3(0.16, 0.42, 0.42), film * 0.75) * uLight;
        float gloss = clamp(fres * (0.55 + 0.45 * film), 0.0, 0.85);
        col = mix(col, sheen, gloss);
        float alpha = max(damp * 0.5, film * 0.62);
        alpha = max(alpha, damp * gloss);
        col = mix(col, vec3(0.98, 0.95, 0.9) * mix(uLight, vec3(1.0), 0.12), foam);
        alpha = max(alpha, foam * 0.9);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`
  });
  const swash = new THREE.Mesh(sheet, wet);
  swash.frustumCulled = false;
  swash.renderOrder = -1;
  const setDaylight = (d: Daylight): void => {
    const u = material.uniforms;
    for (const sun of [u.uSun, wet.uniforms.uSun]) (sun.value as THREE.Vector3).copy(d.glint);
    (u.uHorizon.value as THREE.Color).copy(d.horizon);
    (u.uZenith.value as THREE.Color).copy(d.zenith);
    (u.uGlint.value as THREE.Color).copy(d.glintColor);
    (u.uLight.value as THREE.Color).copy(d.light);
  };
  return { mesh, swash, time, setDaylight };
}


/* ------------------------------------------------------------------ */
/* Heist node visuals                                                  */
/* ------------------------------------------------------------------ */

interface NodeContext {
  t: number;
  dt: number;
  /** Cameras of the building this breaker feeds are dark. */
  powerCut: boolean;
}

interface NodeVisual {
  id: string;
  type: HeistNodeType;
  group: THREE.Group;
  /** Height above the node group's origin where the highlight arrow floats. */
  markerY: number;
  /** World-space nudge that keeps the arrow in front of a door instead of inside it. */
  markerOffset?: { x: number; z: number };
  /** Which building a breaker box is bolted to. */
  feeds?: EnterableBuildingId;
  update(state: HeistNodeState, t: number, dt: number, ctx: NodeContext): void;
}

function supportProp(layout: readonly EnterableBuildingSpec[], node: { buildingId?: EnterableBuildingId; pos: Vec3 }): InteriorPropSpec | undefined {
  return layout
    .find((e) => e.id === node.buildingId)
    ?.interiorProps.filter((p) => p.kind !== 'vault_frame' && p.kind !== 'rug' && p.kind !== 'corkboard')
    .find((p) => Math.abs(p.pos.x - node.pos.x) <= p.size.x / 2 && Math.abs(p.pos.z - node.pos.z) <= p.size.z / 2);
}

/** Nearest enterable building and the outward direction of the wall a fixture hangs on. */
export function breakerMount(pos: Vec3): { building: EnterableBuildingSpec; dir: Dir } {
  let best: { building: EnterableBuildingSpec; dir: Dir; d: number } | null = null;
  for (const building of CITY_LAYOUT.enterableBuildings) {
    const b = building.bounds;
    const gaps: Array<[Dir, number]> = [['W', b.minX - pos.x], ['E', pos.x - b.maxX], ['N', b.minZ - pos.z], ['S', pos.z - b.maxZ]];
    const [dir, d] = gaps.reduce((a, c) => (c[1] > a[1] ? c : a));
    if (d >= -0.5 && (!best || d < best.d) && inRect(b, pos.x, pos.z, 3)) best = { building, dir, d };
  }
  return best ?? { building: CITY_LAYOUT.enterableBuildings[0], dir: 'S' };
}

function electronicsDisplay(lib: MaterialLibrary, loot: THREE.Group, id: string): void {
  const pb = new PartBuilder();
  const glow = new GeometryBatch();
  if (id.endsWith('1')) {
    // Gaming tower, monitor and keyboard
    pb.box(0x14161b, -0.52, 0.3, 0, 0.3, 0.46, 0.56);
    glow.box(lib.glass(0x9fe8ff, 0.3), -0.52, 0.3, 0.285, 0.26, 0.42, 0.01, { cast: false });
    for (const [i, c] of [[0, 0xff3d8b], [1, 0x36c6ff], [2, 0x8a5bff]] as const) glow.add(lib.emissive(c, 2.4), new THREE.TorusGeometry(0.055, 0.012, 8, 20), -0.52, 0.16 + i * 0.14, 0.292, { cast: false });
    pb.box(0x14161b, 0.2, 0.36, -0.12, 0.78, 0.42, 0.03);
    pb.box(0x2b3138, 0.2, 0.12, -0.16, 0.08, 0.14, 0.04);
    pb.box(0x2b3138, 0.2, 0.07, -0.14, 0.32, 0.02, 0.2);
    glow.add(lib.canvas('pc-screen', 256, 144, (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, '#1b1f5a');
      g.addColorStop(0.5, '#d0386f');
      g.addColorStop(1, '#ffb648');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#fff';
      ctx.font = 'italic 900 38px "Arial Black", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('RTX 9090', w / 2, h / 2 + 12);
    }, 1.1), new THREE.PlaneGeometry(0.74, 0.38), 0.2, 0.36, -0.1, { keepUv: true, cast: false });
    pb.box(0x1d2026, 0.18, 0.08, 0.24, 0.56, 0.03, 0.18);
    for (let i = 0; i < 9; i++) glow.box(lib.emissive([0xff3d8b, 0x36c6ff, 0x4dffa0][i % 3], 1.4), -0.04 + i * 0.055, 0.1, 0.24, 0.04, 0.012, 0.13, { cast: false });
  } else if (id.endsWith('2')) {
    // Three vintage cameras on risers
    for (const [i, x] of [[0, -0.52], [1, 0], [2, 0.52]] as const) {
      const y = i === 1 ? 0.18 : 0.08;
      pb.box(0xe9e2d6, x, y / 2 + 0.03, 0, 0.38, y, 0.4);
      pb.box([0x6b3a22, 0x1d2026, 0x2f5a4a][i], x, y + 0.13, 0, 0.32, 0.16, 0.12);
      pb.box(0xc9d2d8, x, y + 0.225, 0, 0.32, 0.04, 0.12);
      pb.box(0xc9d2d8, x, y + 0.265, 0, 0.1, 0.05, 0.09);
      pb.cyl(0xc9d2d8, x, y + 0.13, 0.1, 0.075, 0.08, 0.1, 20, { rx: Math.PI / 2 });
      pb.cyl(0x0c1016, x, y + 0.13, 0.155, 0.058, 0.058, 0.012, 20, { rx: Math.PI / 2 });
      pb.sphere(0x4a78c0, x + 0.015, y + 0.145, 0.155, 0.024, 1, 1, 0.4, 8);
      pb.cyl(0xc9d2d8, x + 0.11, y + 0.255, 0, 0.022, 0.022, 0.03, 10);
    }
  } else {
    // Turntable, valve amp and bookshelf speakers
    for (const s of [-1, 1]) {
      pb.box(0x6b3f26, s * 0.62, 0.27, 0, 0.28, 0.42, 0.3);
      pb.cyl(0x15181c, s * 0.62, 0.2, 0.155, 0.095, 0.095, 0.02, 20, { rx: Math.PI / 2 });
      pb.cyl(0xd9b04c, s * 0.62, 0.2, 0.17, 0.035, 0.05, 0.02, 14, { rx: Math.PI / 2 });
      pb.cyl(0x15181c, s * 0.62, 0.38, 0.155, 0.045, 0.045, 0.02, 14, { rx: Math.PI / 2 });
    }
    pb.box(0x7a4a2c, 0, 0.12, 0.04, 0.72, 0.1, 0.52);
    pb.cyl(0x101215, -0.06, 0.185, 0.04, 0.22, 0.22, 0.02, 32);
    pb.cyl(0xd9533c, -0.06, 0.197, 0.04, 0.07, 0.07, 0.008, 20);
    pb.box(0xd4dadf, 0.24, 0.21, 0.02, 0.02, 0.02, 0.32, { ry: 0.35 });
    pb.box(0xaab4bd, 0, 0.12, -0.36, 0.6, 0.12, 0.2);
    for (let i = 0; i < 4; i++) glow.add(lib.emissive(0xff9a3c, 2.2), new THREE.CapsuleGeometry(0.028, 0.06, 3, 8), -0.2 + i * 0.13, 0.24, -0.36, { cast: false });
  }
  loot.add(pb.mesh(lib.painted(0.35, 0.35)));
  glow.build(loot);
}

/** What you see when the safe door swings: goods that match the job, not anonymous cash. */
function stockSafe(lib: MaterialLibrary, mb: GeometryBatch, spec: HeistNodeSpec, s: number): void {
  const gem = (hue: number): THREE.Material =>
    lib.material(`gem:${hue}`, () => new THREE.MeshStandardMaterial({ color: hue, emissive: hue, emissiveIntensity: 0.45, roughness: 0.05, metalness: 0.3, flatShading: true }));
  switch (spec.itemCategory) {
    case 'medical':
      for (let i = 0; i < 6; i++) {
        mb.box(lib.flat(0xf7fbff, 0.6), (-0.26 + (i % 3) * 0.26) * s, (0.17 + Math.floor(i / 3) * 0.42) * s, 0.08 * s, 0.22 * s, 0.17 * s, 0.34 * s);
        mb.box(lib.flat(0xd9303c, 0.6), (-0.26 + (i % 3) * 0.26) * s, (0.17 + Math.floor(i / 3) * 0.42) * s, 0.255 * s, 0.12 * s, 0.04 * s, 0.01);
        mb.box(lib.flat(0xd9303c, 0.6), (-0.26 + (i % 3) * 0.26) * s, (0.17 + Math.floor(i / 3) * 0.42) * s, 0.255 * s, 0.04 * s, 0.12 * s, 0.01);
      }
      break;
    case 'electronics':
      for (let i = 0; i < 8; i++) {
        mb.box(lib.flat(0x1b2027, 0.3, 0.5), (-0.3 + (i % 4) * 0.2) * s, (0.12 + Math.floor(i / 4) * 0.45) * s, 0.1 * s, 0.15 * s, 0.07 * s, 0.32 * s);
        mb.box(lib.emissive(0x36e0ff, 2), (-0.3 + (i % 4) * 0.2) * s, (0.12 + Math.floor(i / 4) * 0.45) * s, 0.265 * s, 0.08 * s, 0.02 * s, 0.01, { cast: false });
      }
      break;
    case 'jewelry':
    case 'art': {
      const hues = spec.itemCategory === 'jewelry' ? [0xd8f4ff, 0xf0fbff, 0xc4ecff] : [0xff5a78, 0x37e29a, 0x6fa8ff];
      for (let i = 0; i < 16; i++) mb.add(gem(hues[i % 3]), new THREE.OctahedronGeometry((0.05 + (i % 3) * 0.014) * s), (-0.3 + (i % 6) * 0.12) * s, (0.13 + Math.floor(i / 10) * 0.42) * s, (0 + ((i * 5) % 4) * 0.09) * s, { rx: i, ry: i * 2 });
      mb.box(lib.flat(0x5e1428, 0.95), 0, 0.09 * s, 0.1 * s, 0.8 * s, 0.03, 0.5 * s);
      break;
    }
    default:
      for (let i = 0; i < 4; i++) mb.box(lib.flat([0x7a2f2a, 0x2b4a70, 0x2f6f5c, 0xb8862f][i], 0.8), (-0.24 + i * 0.16) * s, 0.24 * s, 0.1 * s, 0.1 * s, 0.32 * s, 0.4 * s);
      for (let i = 0; i < 3; i++) mb.box(lib.cash(), (-0.2 + i * 0.2) * s, 0.58 * s, 0.1 * s, 0.16 * s, 0.07 * s, 0.34 * s, { keepUv: true });
  }
}

const BACK_DOOR_SWING = THREE.MathUtils.degToRad(105);

/** Steel service door in a recessed frame, with a keypad lock and an alley sconce. Local +Z faces the alley. */
function buildBackDoor(lib: MaterialLibrary, visual: NodeVisual, bd: BackDoorSpec): void {
  const { group } = visual;
  const v = DIR_VEC[bd.facing];
  group.position.set(bd.center.x, 0, bd.center.z);
  group.rotation.y = DIR_YAW[bd.facing];
  const t = bd.thickness;
  const open = bd.width - t;
  const jamb = 0.13;
  const leafW = open - jamb * 2 - 0.02;
  const leafH = bd.height - jamb - 0.05;
  const face = t / 2;
  const steel = lib.painted(0.42, 0.55);

  const fixed = new PartBuilder();
  for (const s of [-1, 1]) {
    fixed.box(0x39424a, s * (open / 2 - jamb / 2), bd.height / 2, 0, jamb, bd.height, t + 0.08);
    fixed.box(0x4b555e, s * (open / 2 + 0.05), bd.height / 2, face + 0.03, 0.16, bd.height + 0.1, 0.06);
  }
  fixed.box(0x39424a, 0, bd.height - jamb / 2, 0, open, jamb, t + 0.08);
  fixed.box(0x4b555e, 0, bd.height + 0.06, face + 0.03, open + 0.26, 0.16, 0.06);
  fixed.box(0x8d979e, 0, WALK_Y + 0.02, 0, open - jamb * 2, 0.03, t + 0.1);
  // Rain hood and its sconce
  fixed.box(0x39424a, 0, bd.height + 0.66, face + 0.3, open + 0.5, 0.06, 0.62, { rx: 0.14 });
  for (const s of [-1, 1]) fixed.box(0x39424a, s * (open / 2 + 0.12), bd.height + 0.52, face + 0.24, 0.05, 0.05, 0.52, { rx: 0.62 });
  fixed.box(0x23282d, 0, bd.height + 0.42, face + 0.06, 0.16, 0.22, 0.12);
  fixed.cyl(0x23282d, 0, bd.height + 0.45, face + 0.17, 0.05, 0.16, 0.14, 14);
  // Keypad on the latch side
  const kx = -(open / 2 + 0.38);
  fixed.box(0x23282d, kx, 1.34, face + 0.035, 0.2, 0.34, 0.07);
  fixed.box(0x5a646d, kx, 1.34, face + 0.03, 0.24, 0.38, 0.04);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) fixed.box(0xc9d0d5, kx + (c - 1) * 0.05, 1.36 - r * 0.046, face + 0.075, 0.034, 0.03, 0.014);
  fixed.cyl(0x8d979e, kx, 0.72, face + 0.03, 0.02, 0.02, 0.86, 8);
  group.add(fixed.mesh(steel));

  const bulb = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.05, 16), lib.emissive(0xffb765, 4));
  bulb.position.set(0, bd.height + 0.37, face + 0.17);
  group.add(bulb);
  const wash = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 3.4), lib.lightPool(0xff9a45, 0.42));
  wash.position.set(0, bd.height - 0.35, face + 0.075);
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 3.6), lib.lightPool(0xff9a45, 0.34));
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(0, WALK_Y + 0.02, face + 1.1);
  group.add(wash, pool);

  // Hinged at the inner face so the leaf clears the frame as it swings inside
  const hinge = new THREE.Group();
  hinge.position.set(leafW / 2, 0, -face + 0.1);
  const leaf = new PartBuilder();
  const lx = -leafW / 2;
  const ly = leafH / 2 + 0.05;
  const paint = 0x66727b;
  leaf.box(paint, lx, ly, 0, leafW, leafH, 0.07);
  for (const s of [-1, 1]) {
    const z = s * 0.042;
    // Pressed panels, kick plate and a push bar on both sides
    leaf.box(0x75818a, lx, ly + 0.55, z, leafW - 0.3, leafH * 0.32, 0.02);
    leaf.box(0x75818a, lx, ly - 0.42, z, leafW - 0.3, leafH * 0.24, 0.02);
    leaf.box(0xb4bcc1, lx, 0.2, z, leafW - 0.08, 0.26, 0.015);
    leaf.box(0xc9d0d5, lx, 1.12, s * 0.11, leafW - 0.26, 0.07, 0.05);
    for (const e of [-1, 1]) leaf.box(0x39424a, lx + e * (leafW / 2 - 0.17), 1.12, s * 0.07, 0.1, 0.13, 0.08);
  }
  leaf.box(0xe0a52a, lx, 1.92, 0.056, 0.56, 0.2, 0.008);
  leaf.box(0x2a2014, lx, 1.95, 0.062, 0.44, 0.035, 0.006);
  leaf.box(0x2a2014, lx, 1.89, 0.062, 0.3, 0.03, 0.006);
  for (const y of [0.4, 1.25, 2.1]) leaf.cyl(0x9aa4ab, 0.0, y, -0.02, 0.03, 0.03, 0.18, 10);
  hinge.add(leaf.mesh(steel));
  group.add(hinge);

  const led = new THREE.MeshStandardMaterial({ color: 0x120404, emissive: 0xff2626, emissiveIntensity: 5 });
  const screen = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.045, 0.012), led);
  screen.position.set(kx, 1.45, face + 0.076);
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), led);
  dot.position.set(-(open / 2 - 0.06), 1.35, face + 0.05);
  group.add(screen, dot);

  visual.markerY = 1.75;
  visual.markerOffset = { x: v.x * 0.95, z: v.z * 0.95 };
  let swing = -1;
  visual.update = (s, t, dt) => {
    const unlocked = s.status === 'looted';
    const target = unlocked ? BACK_DOOR_SWING : 0;
    // First frame after loading a save snaps into place
    swing = swing < 0 ? target : damp(swing, target, 3.4, dt);
    if (Math.abs(swing - target) < 0.002) swing = target;
    hinge.rotation.y = -swing;
    const picking = !unlocked && (s.status === 'active' || s.progress > 0);
    // Saturated primaries: ACES drags bright mixed reds toward orange
    led.emissive.setHex(unlocked ? 0x0cff50 : picking ? 0xff8a10 : 0xff0030);
    led.emissiveIntensity = picking ? (Math.sin(t * 22) > 0 ? 4 : 0.2) : unlocked ? 2.6 : 1 + Math.sin(t * 3) * 0.2;
  };
}

/** Soft pulsing ring on the floor that says "stand here". */
function floorRing(color: number, r: number): { mesh: THREE.Mesh; update(t: number): void } {
  const geo = new THREE.RingGeometry(r * 0.86, r, 48);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0.05;
  mesh.renderOrder = 3;
  return {
    mesh,
    update: (t) => {
      const k = 0.5 + 0.5 * Math.sin(t * 2.6);
      mat.opacity = 0.4 + k * 0.45;
      mesh.scale.setScalar(0.96 + k * 0.08);
    }
  };
}

function createNodeVisual(lib: MaterialLibrary, layout: readonly EnterableBuildingSpec[], spec: HeistNodeSpec): NodeVisual {
  const group = new THREE.Group();
  group.name = `node:${spec.id}`;
  const support = supportProp(layout, spec);
  const base = support ? support.pos.y + support.size.y / 2 : WALK_Y;
  group.position.set(spec.pos.x, base, spec.pos.z);
  const steel = lib.flat(0x59636f, 0.35, 0.75);
  const visual: NodeVisual = { id: spec.id, type: spec.type, group, markerY: 1.2, update: () => undefined };

  switch (spec.type) {
    case 'goods_shelf': {
      const support = supportProp(layout, spec);
      const onShelf = support?.kind === 'shelf';
      const loot = new THREE.Group();
      const lp = new PartBuilder();
      const glowMat = new THREE.MeshStandardMaterial({ color: 0x3a2c08, emissive: 0xffd257, emissiveIntensity: 1 });
      const strips = new GeometryBatch();
      const goods = new GeometryBatch();
      if (onShelf && support) {
        // Premium display trays pulled out of both faces of the gondola
        group.position.y = support.pos.y - support.size.y / 2 + 0.98;
        const cosmetics = spec.id.endsWith('1');
        const tray = new PartBuilder();
        for (const side of [-1, 1]) {
          const z = side * (support.size.z / 2 + 0.1);
          tray.box(0xf4f9fb, 0, 0, z, 2.0, 0.05, 0.42);
          tray.box(0x0a6fae, 0, 0.02, z + side * 0.215, 2.0, 0.12, 0.02);
          strips.box(glowMat, 0, 0.52, z + side * 0.02, 2.0, 0.03, 0.04, { cast: false });
          for (let i = 0; i < 7; i++) {
            const x = -0.84 + i * 0.28;
            if (cosmetics) {
              lp.box([0x20222a, 0xd9478a, 0xf4e3d0][i % 3], x, 0.14, z, 0.16, 0.22, 0.14);
              lp.cyl(0xe0b04a, x, 0.29, z, 0.035, 0.035, 0.09, 12);
              lp.box(0xe0b04a, x, 0.15, z + side * 0.073, 0.1, 0.05, 0.006);
            } else {
              lp.cyl(i % 2 ? 0xf08a2c : 0xffffff, x, 0.13, z, 0.075, 0.075, 0.2, 16);
              lp.cyl(0xf7fbff, x, 0.255, z, 0.08, 0.08, 0.05, 16);
              lp.box(0xd9303c, x, 0.13, z + side * 0.074, 0.09, 0.07, 0.01);
            }
          }
        }
        group.add(tray.mesh(lib.painted(0.5, 0.1)));
        visual.markerY = 1.5;
      } else {
        // Counter-top crate: whisky in straw, or stacked tobacco cartons
        const crate = new PartBuilder();
        const whisky = spec.id.endsWith('1');
        const whiskyLabel = lib.canvas('whisky-label', 1024, 256, (ctx, w, h) => {
          ctx.fillStyle = '#f1e4c4';
          ctx.fillRect(0, 0, w, h);
          ctx.textAlign = 'center';
          for (const at of [0.25, 0.75]) {
            ctx.strokeStyle = '#9a6a1c';
            ctx.lineWidth = 5;
            ctx.strokeRect(w * (at - 0.17), 14, w * 0.34, h - 28);
            ctx.fillStyle = '#3a1a0c';
            ctx.font = '700 54px Georgia, serif';
            ctx.fillText('OLD HARBOR', w * at, 92, w * 0.3);
            ctx.font = 'italic 30px Georgia, serif';
            ctx.fillText('Single Malt Whisky', w * at, 138, w * 0.3);
            ctx.fillStyle = '#9b2c2c';
            ctx.font = '700 46px Georgia, serif';
            ctx.fillText('18 年', w * at, 198);
          }
        });
        crate.box(0x8a5a34, 0, 0.03, 0, 0.8, 0.06, 1.3);
        for (const s of [-1, 1]) {
          crate.box(0xa9713f, s * 0.4, 0.14, 0, 0.04, 0.24, 1.3);
          crate.box(0xa9713f, 0, 0.14, s * 0.64, 0.8, 0.24, 0.04);
        }
        group.add(crate.mesh(lib.painted(0.8, 0)));
        for (const s of [-1, 1]) strips.box(glowMat, s * 0.43, 0.27, 0, 0.02, 0.03, 1.3, { cast: false });
        if (whisky) {
          lp.box(0xe3c77a, 0, 0.1, 0, 0.74, 0.08, 1.22);
          for (let i = 0; i < 8; i++) {
            const x = -0.18 + (i % 2) * 0.36;
            const z = -0.45 + Math.floor(i / 2) * 0.3;
            drinkBottle(lib, goods, lp, x, 0.13, z, DRINK.coffee, { glass: true, k: 1.95, yaw: -Math.PI / 2 + Math.sin(i * 5) * 0.3, tint: i % 3 ? 0xa8540f : 0x6e2a08, cap: 0xd9b04c, label: whiskyLabel, seg: 22 });
          }
        } else for (let i = 0; i < 12; i++) {
          const layer = Math.floor(i / 6);
          lp.box([0xc4302b, 0xf4ede0, 0x24509a][i % 3], -0.18 + (i % 2) * 0.36, 0.13 + layer * 0.14, -0.42 + Math.floor((i % 6) / 2) * 0.42, 0.32, 0.13, 0.38);
          lp.box(0xe0b04a, -0.18 + (i % 2) * 0.36, 0.198 + layer * 0.14, -0.42 + Math.floor((i % 6) / 2) * 0.42, 0.32, 0.008, 0.06);
        }
        visual.markerY = 1.15;
      }
      strips.build(group);
      goods.build(loot);
      loot.add(lp.mesh(lib.painted(0.35, 0.15)));
      group.add(loot);
      visual.update = (s, t) => {
        const looted = s.status === 'looted';
        loot.visible = !looted;
        loot.position.x = s.status === 'active' ? Math.sin(t * 38) * 0.008 : 0;
        glowMat.emissiveIntensity = looted ? 0.03 : 1.1 + Math.sin(t * 2.6) * 0.5;
      };
      break;
    }
    case 'register_valuables': {
      // Open deposit tray on the teller counter: coin set to the west, bearer bonds to the east
      const pb = new PartBuilder();
      pb.box(0x4b5661, 0, 0.05, 0, 1.1, 0.1, 0.72);
      for (const s of [-1, 1]) {
        pb.box(0x7d8893, s * 0.53, 0.14, 0, 0.04, 0.14, 0.72);
        pb.box(0x7d8893, 0, 0.14, s * 0.34, 1.1, 0.14, 0.04);
      }
      pb.box(0x5e1428, 0, 0.11, 0, 1.02, 0.02, 0.64);
      pb.box(0x59646f, 0, 0.42, -0.42, 1.1, 0.66, 0.04, { rx: -0.35 });
      group.add(pb.mesh(lib.painted(0.35, 0.6)));
      const loot = new THREE.Group();
      const lb = new GeometryBatch();
      if (spec.id.endsWith('1')) {
        for (let i = 0; i < 15; i++) {
          const n = 2 + ((i * 7) % 5);
          for (let k = 0; k < n; k++) lb.cyl(lib.gold(), -0.4 + (i % 5) * 0.2, 0.14 + k * 0.032, -0.2 + Math.floor(i / 5) * 0.2, 0.078, 0.078, 0.028, 18);
        }
      } else {
        for (let i = 0; i < 3; i++) {
          for (let k = 0; k < 4; k++) lb.box(lib.flat(k % 2 ? 0xf6eed6 : 0xe6f0dc, 0.9), -0.32 + i * 0.32, 0.135 + k * 0.022, 0, 0.27, 0.018, 0.5, { ry: (k - 1.5) * 0.04 });
          lb.box(lib.flat(0x2f6f4f, 0.8), -0.32 + i * 0.32, 0.222, 0, 0.24, 0.008, 0.46);
          lb.cyl(lib.gold(), -0.32 + i * 0.32, 0.23, 0.08, 0.05, 0.05, 0.012, 16);
        }
      }
      lb.build(loot);
      group.add(loot);
      visual.markerY = 1.15;
      visual.update = (s, t) => {
        loot.visible = s.status !== 'looted';
        loot.position.x = s.status === 'active' ? Math.sin(t * 38) * 0.008 : 0;
      };
      break;
    }
    case 'art_piece': {
      const loot = new THREE.Group();
      const variant = spec.id.slice(-1);
      if (variant === '1') {
        // "Sunset over the Bay" on a gilt easel, painted on both sides of the plinth's sight line
        const lb = new GeometryBatch();
        const art = lib.canvas('art:sunset-bay', 512, 384, (ctx, w, h) => {
          const sky = ctx.createLinearGradient(0, 0, 0, h * 0.62);
          sky.addColorStop(0, '#3a4a86');
          sky.addColorStop(0.5, '#e2697a');
          sky.addColorStop(1, '#ffc765');
          ctx.fillStyle = sky;
          ctx.fillRect(0, 0, w, h);
          ctx.fillStyle = '#fff1c4';
          ctx.beginPath();
          ctx.arc(w * 0.56, h * 0.56, 40, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#1d5a76';
          ctx.fillRect(0, h * 0.62, w, h * 0.38);
          for (let i = 0; i < 34; i++) {
            ctx.fillStyle = i % 2 ? 'rgba(255,214,130,0.75)' : 'rgba(120,196,206,0.5)';
            const y = h * 0.64 + i * 4;
            const spread = 26 + i * 3;
            ctx.fillRect(w * 0.56 - spread / 2 + Math.sin(i * 2.3) * 22, y, spread, 2.6);
          }
          ctx.fillStyle = '#20283c';
          ctx.beginPath();
          ctx.moveTo(0, h * 0.62);
          ctx.lineTo(60, h * 0.42);
          ctx.lineTo(120, h * 0.52);
          ctx.lineTo(190, h * 0.62);
          ctx.fill();
        }, 0.2);
        for (const s of [0, Math.PI]) lb.at(0, 0.82, 0, s, () => {
          lb.add(art, new THREE.PlaneGeometry(1.3, 0.98), 0, 0, 0.055, { keepUv: true, cast: false });
        });
        for (const s of [-1, 1]) {
          lb.box(lib.gold(), 0, 0.82 + s * 0.55, 0, 1.54, 0.13, 0.12);
          lb.box(lib.gold(), s * 0.71, 0.82, 0, 0.13, 1.23, 0.12);
        }
        lb.box(lib.flat(0x3a2417, 0.8), 0, 0.82, 0, 1.3, 0.98, 0.08);
        lb.build(loot);
        const easel = new PartBuilder();
        for (const s of [-1, 1]) easel.box(0x5a3b26, s * 0.42, 0.16, 0, 0.07, 0.34, 0.5);
        easel.box(0x5a3b26, 0, 0.2, 0.1, 1.0, 0.05, 0.08);
        group.add(easel.mesh(lib.painted(0.7, 0)));
        visual.markerY = 1.95;
      } else if (variant === '2') {
        // Ancient bronze: a discus thrower in the round, patinated
        const pb = new PartBuilder();
        const bronze = 0x9a6a34;
        const patina = 0x4f8f7a;
        pb.cyl(0x2b2f36, 0, 0.06, 0, 0.42, 0.48, 0.12, 24);
        pb.capsule(bronze, -0.13, 0.42, 0.04, 0.075, 0.42, { rx: -0.25, rz: -0.12 });
        pb.capsule(bronze, 0.16, 0.42, -0.06, 0.075, 0.42, { rx: 0.35, rz: 0.2 });
        pb.capsule(bronze, 0, 0.86, 0, 0.145, 0.3, { rz: 0.28, rx: -0.2 });
        pb.capsule(patina, 0, 0.7, 0, 0.14, 0.12, { rz: Math.PI / 2 });
        pb.sphere(bronze, -0.14, 1.24, -0.03, 0.115, 0.92, 1.15, 1, 16);
        pb.sphere(patina, -0.14, 1.3, 0.0, 0.118, 0.95, 0.8, 1, 14);
        pb.capsule(bronze, 0.26, 1.14, 0.0, 0.055, 0.46, { rz: -1.05 });
        pb.capsule(bronze, -0.34, 0.88, 0.05, 0.055, 0.4, { rz: -0.6 });
        pb.cyl(0xc79a4a, 0.55, 1.33, 0, 0.2, 0.2, 0.05, 26, { rx: Math.PI / 2, ry: 0.4 });
        loot.add(pb.mesh(lib.painted(0.32, 0.8)));
        visual.markerY = 1.95;
      } else {
        // Limited-edition print in a clear display box
        const lb = new GeometryBatch();
        const art = lib.canvas('art:print', 384, 384, (ctx, w, h) => {
          ctx.fillStyle = '#fdfaf0';
          ctx.fillRect(0, 0, w, h);
          const tones = ['#ff4f6d', '#24b6c4', '#ffc93a', '#2b2f52'];
          for (let i = 0; i < 4; i++) {
            const x = 28 + (i % 2) * 168;
            const y = 28 + Math.floor(i / 2) * 168;
            ctx.fillStyle = tones[i];
            ctx.fillRect(x, y, 160, 160);
            ctx.fillStyle = tones[(i + 1) % 4];
            ctx.beginPath();
            ctx.arc(x + 80, y + 74, 46, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = tones[(i + 2) % 4];
            ctx.fillRect(x + 28, y + 62, 104, 22);
          }
        }, 0.2);
        for (const s of [0, Math.PI]) lb.at(0, 0.62, 0, s, () => {
          lb.add(art, new THREE.PlaneGeometry(0.94, 0.94), 0, 0, 0.035, { keepUv: true, cast: false });
        });
        lb.box(lib.flat(0x14171c, 0.4, 0.4), 0, 0.62, 0, 1.06, 1.06, 0.06);
        lb.build(loot);
        const glass = new THREE.Mesh(new THREE.BoxGeometry(1.32, 1.3, 0.7), lib.glass(0xe2f6ff, 0.16));
        glass.position.y = 0.65;
        glass.renderOrder = 2;
        loot.add(glass);
        visual.markerY = 1.85;
      }
      group.add(loot);
      const vacant = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.012, 0.3), lib.sign('GONE', { width: 0.62, height: 0.3, background: '#f4efe6', color: '#9b2c2c', font: 'serif', emissive: 0.4 }));
      vacant.position.y = 0.012;
      group.add(vacant);
      visual.update = (s, t) => {
        const looted = s.status === 'looted';
        loot.visible = !looted;
        vacant.visible = looted;
        loot.rotation.y = variant === '2' ? t * 0.18 : 0;
        loot.position.y = s.status === 'active' ? 0.03 + Math.sin(t * 30) * 0.008 : 0;
      };
      break;
    }
    case 'bullion_case': {
      const stand = new PartBuilder();
      stand.box(0x2f363e, 0, 0.3, 0, 1.5, 0.6, 0.9);
      stand.box(0x8b96a0, 0, 0.62, 0, 1.6, 0.05, 1.0);
      for (const s of [-1, 1]) stand.box(0xf0b429, 0, 0.3, s * 0.455, 1.5, 0.08, 0.01);
      group.add(stand.mesh(lib.painted(0.4, 0.55)));
      const box = new THREE.Group();
      box.position.y = 0.645;
      const shell = new PartBuilder();
      shell.box(0xb8c2ca, 0, 0.05, 0, 1.16, 0.1, 0.7);
      for (const s of [-1, 1]) {
        shell.box(0xb8c2ca, s * 0.56, 0.18, 0, 0.04, 0.2, 0.7);
        shell.box(0xb8c2ca, 0, 0.18, s * 0.33, 1.16, 0.2, 0.04);
        shell.box(0x23292f, s * 0.35, 0.2, 0.36, 0.12, 0.08, 0.03);
      }
      shell.box(0x14181d, 0, 0.11, 0, 1.08, 0.03, 0.62);
      shell.box(0xb8c2ca, 0, 0.56, -0.5, 1.16, 0.7, 0.05, { rx: -0.4 });
      shell.box(0x14181d, 0, 0.55, -0.465, 1.06, 0.6, 0.02, { rx: -0.4 });
      box.add(shell.mesh(lib.painted(0.28, 0.75)));
      const loot = new THREE.Group();
      const lb = new GeometryBatch();
      const platinum = lib.flat(0xeaf2f7, 0.14, 0.95);
      const gem = lib.material(`gem:${0xd8f4ff}`, () => new THREE.MeshStandardMaterial({ color: 0xd8f4ff, emissive: 0xd8f4ff, emissiveIntensity: 0.45, roughness: 0.05, metalness: 0.3, flatShading: true }));
      for (let i = 0; i < 6; i++) lb.box(platinum, -0.38 + (i % 3) * 0.18, 0.17 + Math.floor(i / 3) * 0.075, 0, 0.15, 0.065, 0.46);
      for (let i = 0; i < 18; i++) lb.add(gem, new THREE.OctahedronGeometry(0.045 + (i % 3) * 0.012), 0.2 + (i % 5) * 0.075, 0.17 + (i % 2) * 0.05, -0.2 + Math.floor(i / 5) * 0.13, { ry: i, rx: i * 2 });
      lb.build(loot);
      box.add(loot);
      group.add(box);
      visual.markerY = 1.9;
      visual.update = (s, t) => {
        const looted = s.status === 'looted';
        box.visible = !looted;
        box.rotation.z = s.status === 'active' ? Math.sin(t * 34) * 0.006 : 0;
      };
      break;
    }
    case 'breaker_box': {
      const mount = breakerMount(spec.pos);
      const b = mount.building.bounds;
      const v = DIR_VEC[mount.dir];
      // Flush against the outer face of the wall; local +Z points at the street
      const gap = 0.3;
      group.position.set(
        v.x === 0 ? spec.pos.x : (v.x > 0 ? b.maxX : b.minX) + v.x * gap,
        spec.pos.y,
        v.z === 0 ? spec.pos.z : (v.z > 0 ? b.maxZ : b.minZ) + v.z * gap
      );
      group.rotation.y = DIR_YAW[mount.dir];
      visual.feeds = mount.building.id;
      const pb = new PartBuilder();
      pb.box(0x6d7a84, 0, 0, -0.02, 0.92, 1.24, 0.06);
      for (const s of [-1, 1]) {
        pb.box(0x8b98a2, s * 0.44, 0, 0.12, 0.05, 1.24, 0.26);
        pb.box(0x8b98a2, 0, s * 0.6, 0.12, 0.92, 0.05, 0.26);
      }
      pb.box(0x23292f, 0, 0, 0.03, 0.8, 1.1, 0.04);
      for (let i = 0; i < 8; i++) {
        pb.box(0x11151a, -0.17 + (i % 2) * 0.34, 0.36 - Math.floor(i / 2) * 0.2, 0.07, 0.26, 0.13, 0.05);
        pb.box(0xe8ecef, -0.2 + (i % 2) * 0.4, 0.36 - Math.floor(i / 2) * 0.2, 0.105, 0.08, 0.05, 0.04);
      }
      for (const [i, c] of [[0, 0xd9303c], [1, 0xf2c23a], [2, 0x3b82c4]] as const) pb.box(c, -0.16 + i * 0.16, -0.46, 0.07, 0.025, 0.16, 0.025);
      // Conduits climbing to the eaves
      for (const [o, r] of [[-0.24, 0.05], [0.02, 0.04], [0.24, 0.04]]) pb.cyl(0x9aa6ae, o, 0.6 + (mount.building.height - spec.pos.y) * 0.4, 0.06, r, r, (mount.building.height - spec.pos.y) * 0.8, 8);
      pb.cyl(0x9aa6ae, -0.24, -0.94, 0.06, 0.05, 0.05, 0.7, 8);
      group.add(pb.mesh(lib.painted(0.45, 0.5)));
      const door = new THREE.Group();
      door.position.set(-0.44, 0, 0.26);
      const dp = new PartBuilder();
      dp.box(0x93a1ab, 0.44, 0, 0, 0.88, 1.2, 0.04);
      dp.add(new THREE.CircleGeometry(0.2, 3), 0xf2c23a, 0.44, 0.24, 0.024, { rz: Math.PI / 2 });
      dp.box(0x1b1204, 0.45, 0.27, 0.028, 0.035, 0.1, 0.004, { rz: -0.35 });
      dp.box(0x1b1204, 0.43, 0.2, 0.028, 0.035, 0.1, 0.004, { rz: -0.35 });
      dp.box(0x2b3138, 0.78, -0.05, 0.035, 0.05, 0.18, 0.04);
      door.add(dp.mesh(lib.painted(0.45, 0.5)));
      const ledMat = new THREE.MeshStandardMaterial({ color: 0x06200f, emissive: 0x3dff8a, emissiveIntensity: 4 });
      const led = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 8), ledMat);
      led.position.set(0.44, -0.36, 0.035);
      const halo = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.014, 8, 20), ledMat);
      halo.position.copy(led.position);
      door.add(led, halo);
      group.add(door);
      visual.markerY = 1.15;
      let open = 0;
      visual.update = (s, t, dt, ctx) => {
        const tripped = ctx.powerCut || s.status === 'looted';
        const working = s.status === 'active' || (s.progress > 0 && !tripped);
        open = damp(open, tripped ? 2.1 : working ? 1.5 : 0, 8, dt);
        door.rotation.y = -open;
        const flicker = Math.sin(t * 37) * Math.sin(t * 11.3) > 0.62;
        ledMat.emissive.setHex(tripped ? 0x5aa8ff : working ? 0xffa928 : 0x3dff8a);
        ledMat.emissiveIntensity = tripped ? (flicker ? 5 : 0.02) : working ? 1.6 + Math.sin(t * 30) * 1.2 : 1.5 + Math.sin(t * 2.6) * 0.5;
      };
      break;
    }
    case 'garage_bench': {
      // Tuning tablet on an arm at the end of the bench, with a live car schematic
      const pb = new PartBuilder();
      pb.cyl(0x2b3138, 0.1, 0.02, 0.9, 0.12, 0.15, 0.04, 16);
      pb.cyl(0x8c979f, 0.1, 0.24, 0.9, 0.02, 0.02, 0.44, 8);
      pb.box(0x15181d, 0.06, 0.52, 0.9, 0.05, 0.5, 0.78, { rz: 0.16 });
      group.add(pb.mesh(lib.painted(0.4, 0.4)));
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.44), lib.canvas('tuning-tablet', 512, 312, (ctx, w, h) => {
        ctx.fillStyle = '#071a24';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = 'rgba(90,210,255,0.18)';
        for (let i = 0; i < w; i += 26) ctx.strokeRect(i, 0, 26, h);
        ctx.strokeStyle = '#6fe3ff';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(70, 200);
        ctx.lineTo(90, 156);
        ctx.lineTo(180, 140);
        ctx.lineTo(228, 96);
        ctx.lineTo(328, 96);
        ctx.lineTo(384, 142);
        ctx.lineTo(446, 156);
        ctx.lineTo(450, 200);
        ctx.closePath();
        ctx.stroke();
        for (const x of [150, 380]) {
          ctx.beginPath();
          ctx.arc(x, 204, 30, 0, Math.PI * 2);
          ctx.fillStyle = '#071a24';
          ctx.fill();
          ctx.stroke();
        }
        ctx.fillStyle = '#ffd257';
        ctx.font = '800 34px "Hiragino Sans", sans-serif';
        ctx.fillText('車両チューニング', 24, 52);
        ctx.fillStyle = '#7dffb9';
        ctx.font = '700 26px Menlo, monospace';
        ctx.fillText('[ E ] OPEN', 24, 286);
      }, 1.2));
      screen.position.set(0.03, 0.52, 0.9);
      screen.rotation.set(0, -Math.PI / 2, 0);
      screen.rotateX(-0.16);
      group.add(screen);
      visual.markerY = 1.3;
      break;
    }
    case 'depart_city': {
      // Mission pad on the driveway plus a road sign pointing down to the bay
      group.position.y = WALK_Y;
      const pads: THREE.MeshStandardMaterial[] = [];
      for (let i = 0; i < 4; i++) {
        const mat = new THREE.MeshStandardMaterial({ color: 0x3a2404, emissive: 0xffa928, emissiveIntensity: 1, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -20 });
        pads.push(mat);
        const chevron = new GeometryBatch();
        for (const s of [-1, 1]) {
          const geo = new THREE.PlaneGeometry(1.9, 0.42);
          geo.rotateX(-Math.PI / 2);
          chevron.add(mat, geo, s * 0.72, 0.03, -1.6 + i * 1.35, { ry: s * 0.6, cast: false });
        }
        chevron.build(group);
      }
      const ring = new THREE.Mesh(new THREE.RingGeometry(3.0, 3.14, 56), pads[0]);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.025;
      group.add(ring);
      const pb = new PartBuilder();
      for (const s of [-1, 1]) pb.box(0x6b7680, 5.7 + s * 1.3, 1.5, 4.2, 0.1, 3.0, 0.1);
      pb.box(0xf4f0e4, 5.7, 2.5, 4.2, 3.5, 1.3, 0.08);
      group.add(pb.mesh(lib.painted(0.6, 0.2)));
      const face = lib.sign('PALM BAY ↓', { width: 3.36, height: 1.16, background: '#0b6b4a', color: '#ffffff', border: '#eafff5', emissive: 0.6 });
      for (const s of [0, Math.PI]) {
        const board = new THREE.Mesh(new THREE.PlaneGeometry(3.36, 1.16), face);
        board.position.set(5.7, 2.5, 4.2 + (s ? -0.045 : 0.045));
        board.rotation.y = s;
        group.add(board);
      }
      visual.markerY = 2;
      visual.update = (_s, t) => pads.forEach((m, i) => {
        m.emissiveIntensity = 0.45 + 2.2 * Math.pow(0.5 + 0.5 * Math.sin(t * 3.6 - i * 1.0), 3);
      });
      break;
    }
    case 'fence_premium': {
      // Appraiser's booth in the shade behind the arcade; local +Z is the customer side
      const booth = nearestProp('fence_booth', spec.pos);
      group.position.set(booth.pos.x, WALK_Y, booth.pos.z);
      const pb = new PartBuilder();
      const lb = new GeometryBatch();
      const cloth = [0x4a2a6b, 0xe9b949];
      for (let i = 0; i < 10; i++) {
        const geo = new THREE.BoxGeometry(0.5, 0.05, 3.5);
        geo.rotateX(0.16);
        pb.add(geo, cloth[i % 2], -2.25 + i * 0.5, 2.95, 0);
        pb.box(cloth[i % 2], -2.25 + i * 0.5, 2.56, 1.75, 0.5, 0.3, 0.04);
      }
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) pb.box(0x3a2417, sx * 2.35, 1.5, sz * 1.55, 0.12, 3.0, 0.12);
      pb.box(0x2c1a44, 0, 1.45, -1.6, 4.7, 2.7, 0.05);
      for (const s of [-1, 1]) pb.box(0x2c1a44, s * 2.36, 1.45, -0.9, 0.05, 2.7, 1.4);
      pb.box(0x5a1f3d, 0, 0.5, 0.75, 3.6, 0.96, 0.9);
      pb.box(0x7d2b52, 0, 1.0, 0.75, 3.8, 0.06, 1.04);
      for (let i = 0; i < 7; i++) pb.box(0xe9b949, -1.62 + i * 0.54, 0.86, 1.21, 0.4, 0.05, 0.02);
      // Loupe lamp, scales, ledger and a taste of the stock
      pb.cyl(0x2b2f36, 1.45, 1.06, 0.7, 0.13, 0.15, 0.05, 16);
      pb.cyl(0xc9a24a, 1.45, 1.3, 0.62, 0.016, 0.016, 0.5, 8, { rx: -0.25 });
      pb.cyl(0xc9a24a, 0.72, 1.2, 0.7, 0.014, 0.05, 0.34, 10);
      pb.box(0xc9a24a, 0.72, 1.37, 0.7, 0.46, 0.015, 0.015);
      for (const s of [-1, 1]) pb.cyl(0xc9a24a, 0.72 + s * 0.22, 1.2, 0.7, 0.085, 0.05, 0.03, 16);
      pb.box(0x3a2417, -1.2, 1.05, 0.8, 0.5, 0.05, 0.36, { ry: 0.2 });
      pb.box(0xf3ead2, -1.2, 1.08, 0.8, 0.46, 0.012, 0.33, { ry: 0.2 });
      pb.box(0x14181d, -0.25, 1.05, 0.72, 0.7, 0.05, 0.4);
      // The appraiser: hooded, hat brim low, never looks up
      pb.cyl(0x23202e, 0, 0.95, -0.4, 0.24, 0.32, 0.95, 14);
      pb.capsule(0x23202e, 0, 1.4, -0.4, 0.11, 0.36, { rz: Math.PI / 2 });
      for (const s of [-1, 1]) pb.capsule(0x23202e, s * 0.26, 1.22, -0.1, 0.06, 0.46, { rx: 1.15, ry: s * 0.2 });
      for (const s of [-1, 1]) pb.sphere(0xb98a66, s * 0.22, 1.08, 0.24, 0.055, 1, 0.8, 1.2, 8);
      pb.sphere(0xb98a66, 0, 1.66, -0.38, 0.12, 0.9, 1.1, 1, 14);
      pb.cyl(0x15131c, 0, 1.75, -0.36, 0.27, 0.27, 0.02, 22);
      pb.cyl(0x15131c, 0, 1.84, -0.38, 0.12, 0.14, 0.18, 16);
      pb.cyl(0xe9b949, 0, 1.78, -0.38, 0.143, 0.143, 0.035, 16);
      group.add(pb.mesh(lib.painted(0.75, 0.08)));
      lb.cyl(lib.emissive(0xffdf9b, 2.6), 1.45, 1.54, 0.55, 0.05, 0.13, 0.12, 16, { cast: false });
      lb.box(lib.emissive(0xb06bff, 2.2), 0, 2.74, 1.78, 4.9, 0.05, 0.05, { cast: false });
      const hues = [0xd8f4ff, 0x37e29a, 0xff5a78];
      for (let i = 0; i < 9; i++) lb.add(lib.material(`gem:${hues[i % 3]}`, () => new THREE.MeshStandardMaterial({ color: hues[i % 3], emissive: hues[i % 3], emissiveIntensity: 0.45, roughness: 0.05, metalness: 0.3, flatShading: true })), new THREE.OctahedronGeometry(0.045), -0.5 + (i % 5) * 0.12, 1.12, 0.64 + Math.floor(i / 5) * 0.14, { ry: i });
      lb.build(group);
      visual.markerY = 3.4;
      break;
    }
    case 'enter_casino': {
      // Neon palm gate on the plaza; the hotel front behind carries the marquee
      group.position.y = WALK_Y;
      const gold = lib.gold();
      const gb = new GeometryBatch();
      const chase = chaseMaterials(lib);
      const pillar = nearestProp('casino_pillar', spec.pos);
      const span = Math.abs(pillar.pos.x - spec.pos.x);
      const pz = pillar.pos.z - spec.pos.z;
      for (const s of [-1, 1]) {
        gb.box(lib.surface('marble', 0x3a1420, 0.35), s * span, 0.35, pz, pillar.size.x, 0.7, pillar.size.z);
        gb.cyl(gold, s * span, 2.5, pz, 0.26, 0.34, 3.7, 18);
        for (let i = 0; i < 6; i++) gb.add(chase[i % 3], new THREE.TorusGeometry(0.38, 0.045, 8, 22), s * span, 0.95 + i * 0.58, pz, { rx: Math.PI / 2, cast: false });
      }
      gb.add(gold, new THREE.TorusGeometry(span, 0.2, 10, 48, Math.PI), 0, 4.2, pz);
      gb.add(lib.neon(0xffb52e, 3.4, 1.6), new THREE.TorusGeometry(span - 0.4, 0.07, 8, 48, Math.PI), 0, 4.2, pz, { cast: false });
      gb.add(lib.neon(0xff2f7a, 3.2, 1.4), new THREE.TorusGeometry(span - 0.75, 0.06, 8, 48, Math.PI), 0, 4.2, pz, { cast: false });
      for (let i = 0; i <= 18; i++) {
        const a = (i / 18) * Math.PI;
        gb.add(chase[i % 3], new THREE.SphereGeometry(0.13, 10, 8), Math.cos(a) * (span + 0.35), 4.2 + Math.sin(a) * (span + 0.35), pz, { cast: false });
      }
      gb.add(lib.sign('CASINO', { width: 5.4, height: 1.25, ...ENTERABLE_SIGNS.casino_hall }), new THREE.PlaneGeometry(5.4, 1.25), 0, 5.4, pz - 0.1, { ry: Math.PI, keepUv: true, cast: false });
      gb.box(lib.flat(0x24080f, 0.6), 0, 5.4, pz, 5.6, 1.45, 0.14);
      gb.build(group);
      const pulse = floorRing(0xffc04a, 3.1);
      group.add(pulse.mesh);
      visual.markerY = 3;
      visual.update = (_s, t) => pulse.update(t);
      break;
    }
    case 'exit_casino_city':
    case 'exit_casino_home':
    case 'home_to_casino': {
      group.position.y = WALK_Y;
      const [label, tone, glow] = spec.type === 'exit_casino_city' ? ['街へ', 0x3fe0ff, '#22c8ff'] : spec.type === 'exit_casino_home' ? ['家へ', 0x5affb0, '#2fe08a'] : ['CASINO', 0xffb52e, '#ff9a1f'];
      const ring = floorRing(tone as number, 0.95);
      const card = new THREE.Mesh(new THREE.PlaneGeometry(1.25, 1.25), lib.glyph(label as string, '#fffaf0', glow as string));
      group.add(ring.mesh, card);
      if (spec.type === 'home_to_casino') {
        // Roadside pointer by the porch
        const gb = new GeometryBatch();
        gb.cyl(lib.flat(0x3a2a1c, 0.7), -4.3, 0.95, 0, 0.06, 0.07, 1.9, 10);
        gb.box(lib.flat(0x24080f, 0.6), -4.3, 1.9, 0, 1.7, 0.56, 0.1);
        gb.add(lib.sign('GOLDEN PALM ▶', { width: 1.6, height: 0.48, ...ENTERABLE_SIGNS.casino_hall }), new THREE.PlaneGeometry(1.6, 0.48), -4.3, 1.9, 0.056, { keepUv: true, cast: false });
        gb.add(lib.sign('GOLDEN PALM ▶', { width: 1.6, height: 0.48, ...ENTERABLE_SIGNS.casino_hall }), new THREE.PlaneGeometry(1.6, 0.48), -4.3, 1.9, -0.056, { ry: Math.PI, keepUv: true, cast: false });
        gb.build(group);
      }
      visual.update = (_s, t) => {
        ring.update(t);
        // Below the porch sign at home, at eye level by the casino doors
        card.position.y = (spec.type === 'home_to_casino' ? 1.5 : 2.25) + Math.sin(t * 1.8) * 0.06;
        card.rotation.y = Math.sin(t * 0.8) * 0.5;
      };
      break;
    }
    case 'casino_slots':
    case 'casino_juggler':
    case 'casino_blackjack':
    case 'casino_roulette':
    case 'casino_poker':
    case 'casino_baccarat':
    case 'casino_prize_exchange':
    case 'casino_medal_counter':
    case 'casino_settlement':
    case 'girls_bar_seat':
    case 'tuc_exchange': {
      group.position.y = WALK_Y;
      const ring = floorRing(spec.type === 'casino_slots' || spec.type === 'casino_juggler' || spec.type === 'girls_bar_seat' ? 0xff5ac0 : 0xffc04a, spec.type === 'casino_juggler' ? 0.42 : 0.7);
      group.add(ring.mesh);
      visual.update = (_s, t) => ring.update(t);
      break;
    }
    case 'jewelry_case': {
      const w = 1.7;
      const h = 0.62;
      const d = 1.05;
      const pb = new PartBuilder();
      const tech = spec.itemCategory === 'electronics';
      const metal = tech ? 0xaab4bd : 0xe0b04a;
      pb.box(tech ? 0x15191f : 0x5e1428, 0, 0.03, 0, w, 0.06, d);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) pb.box(metal, sx * (w / 2), h / 2, sz * (d / 2), 0.035, h, 0.035);
      for (const s of [-1, 1]) {
        pb.box(metal, 0, h, s * (d / 2), w, 0.035, 0.035);
        pb.box(metal, s * (w / 2), h, 0, 0.035, 0.035, d);
      }
      group.add(pb.mesh(lib.painted(0.35, 0.5)));
      const glass = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), lib.glass(0xc8f1ff, 0.24));
      glass.position.y = h / 2;
      glass.renderOrder = 2;
      const loot = new THREE.Group();
      let spark: THREE.Mesh | null = null;
      if (tech) electronicsDisplay(lib, loot, spec.id);
      else {
        const lb = new GeometryBatch();
        const hue = spec.id.endsWith('3') ? 0x37e29a : 0xd8f4ff;
        const gemMat = lib.material(`gem:${hue}`, () => new THREE.MeshStandardMaterial({ color: hue, emissive: hue, emissiveIntensity: 0.45, roughness: 0.05, metalness: 0.3, flatShading: true }));
        const watch = spec.id.endsWith('2');
        for (let i = 0; i < 4; i++) {
          const x = -0.6 + i * 0.4;
          lb.cyl(lib.flat(0xf6ecdc, 0.9), x, 0.13, 0.1, 0.09, 0.13, 0.16, 12);
          if (watch) {
            lb.add(lib.gold(), new THREE.TorusGeometry(0.12, 0.028, 8, 22), x, 0.3, 0.1, { ry: 0.5 });
            lb.add(lib.gold(), new THREE.CylinderGeometry(0.075, 0.075, 0.04, 18), x + 0.05, 0.31, 0.21, { rx: Math.PI / 2 });
            lb.add(lib.flat(0x12324c, 0.2, 0.3), new THREE.CylinderGeometry(0.058, 0.058, 0.045, 18), x + 0.05, 0.31, 0.215, { rx: Math.PI / 2 });
          } else {
            lb.add(lib.gold(), new THREE.TorusGeometry(0.1, 0.016, 8, 22), x, 0.31, 0.1);
            lb.add(gemMat, new THREE.OctahedronGeometry(0.075), x, 0.43, 0.1);
          }
          lb.add(gemMat, new THREE.OctahedronGeometry(0.05), x + 0.14, 0.12, -0.3);
        }
        lb.build(loot);
        spark = new THREE.Mesh(new THREE.OctahedronGeometry(0.14), gemMat);
        loot.add(spark);
      }
      group.add(glass, loot);
      const shards = new PartBuilder();
      for (let i = 0; i < 16; i++) shards.box(0xd7f3fa, Math.sin(i * 12.9) * 0.8, 0.075, Math.cos(i * 7.3) * 0.46, 0.1, 0.008, 0.06, { ry: i });
      const broken = shards.mesh(lib.painted(0.1, 0.4), false);
      group.add(broken);
      visual.markerY = 1.25;
      visual.update = (s, t) => {
        const looted = s.status === 'looted';
        glass.visible = !looted;
        loot.visible = !looted;
        broken.visible = looted;
        spark?.position.set(0, 0.36 + Math.sin(t * 1.6) * 0.03, -0.12);
        if (spark) spark.rotation.y = t * 1.4;
      };
      break;
    }
    case 'safe': {
      const s = base > 0.5 ? 1.0 : 1.35;
      const t0 = 0.07 * s;
      const pb = new PartBuilder();
      const body = 0x46505b;
      pb.box(body, 0, s / 2, -s / 2 + t0 / 2, s, s, t0);
      for (const k of [-1, 1]) pb.box(body, k * (s / 2 - t0 / 2), s / 2, 0, t0, s, s);
      pb.box(body, 0, t0 / 2, 0, s, t0, s);
      pb.box(body, 0, s - t0 / 2, 0, s, t0, s);
      pb.box(0x2a3038, 0, s * 0.5, 0, s - t0 * 2, 0.03, s * 0.8);
      for (const k of [-1, 1]) pb.box(0x20252b, k * s * 0.38, -0.01, 0, 0.12, 0.06, s * 0.9);
      group.add(pb.mesh(lib.painted(0.4, 0.6)));
      const money = new THREE.Group();
      const mb = new GeometryBatch();
      stockSafe(lib, mb, spec, s);
      mb.build(money);
      const door = new THREE.Group();
      door.position.set(-s / 2, s / 2, s / 2);
      const dp = new PartBuilder();
      dp.box(0x5a6673, s / 2, 0, 0.05, s * 0.97, s * 0.97, 0.1);
      dp.box(0x343d46, s / 2, 0, 0.105, s * 0.8, s * 0.8, 0.02);
      for (const k of [-0.3, 0.3]) dp.cyl(0xb9c2cb, 0, k * s, 0.05, 0.035, 0.035, 0.16 * s, 8);
      door.add(dp.mesh(lib.painted(0.35, 0.65)));
      const dial = new THREE.Group();
      dial.position.set(s * 0.42, 0.08 * s, 0.13);
      const di = new PartBuilder();
      di.cyl(0xe7ebee, 0, 0, 0, 0.1 * s, 0.12 * s, 0.05, 20, { rx: Math.PI / 2 });
      di.cyl(0x22272d, 0, 0, 0.03, 0.06 * s, 0.06 * s, 0.05, 16, { rx: Math.PI / 2 });
      di.box(0xe0533e, 0, 0.08 * s, 0.03, 0.015, 0.04 * s, 0.01);
      dial.add(di.mesh(lib.painted(0.3, 0.6)));
      const handle = new PartBuilder();
      for (let i = 0; i < 3; i++) handle.box(0xd9b04c, s * 0.74, 0, 0.17, 0.26 * s, 0.03, 0.03, { rz: (i * Math.PI) / 3 });
      handle.cyl(0xd9b04c, s * 0.74, 0, 0.14, 0.04 * s, 0.04 * s, 0.08, 12, { rx: Math.PI / 2 });
      door.add(dial, handle.mesh(lib.painted(0.3, 0.7)));
      const ledMat = new THREE.MeshStandardMaterial({ color: 0x201008, emissive: 0xff4030, emissiveIntensity: 2 });
      const led = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), ledMat);
      led.position.set(s * 0.82, s * 0.36, 0.12);
      door.add(led);
      group.add(money, door);
      visual.markerY = s + 0.65;
      let angle = 0;
      visual.update = (st, t, dt) => {
        const looted = st.status === 'looted';
        money.visible = !looted;
        angle = damp(angle, looted ? -1.95 : 0, 5, dt);
        door.rotation.y = angle;
        dial.rotation.z = looted ? 0 : st.progress * 20 + (st.status === 'active' ? Math.sin(t * 9) * 0.4 : 0);
        ledMat.emissive.setHex(looted ? 0x37e08c : 0xff4030);
        ledMat.emissiveIntensity = st.status === 'active' ? 1.5 + Math.sin(t * 18) * 1.4 : 1.6;
      };
      break;
    }
    case 'vault_door': {
      const vd = CITY_LAYOUT.enterableBuildings.find((b) => b.vaultDoor?.id === spec.id)?.vaultDoor;
      const w = vd?.width ?? 4.4;
      const h = vd?.height ?? 3.5;
      const th = vd?.thickness ?? 0.7;
      const c = vd?.center ?? spec.pos;
      group.position.set(c.x, c.y, c.z);
      // Hinged on the inner west edge, so the slab swings into the vault and clears the lobby partition
      const hinge = new THREE.Group();
      hinge.position.set(-w / 2, 0, -th / 2);
      const door = new THREE.Group();
      door.position.set(w / 2, 0, th / 2);
      hinge.add(door);
      group.add(hinge);
      const slab = new PartBuilder();
      slab.box(0x707c89, 0, 0, 0, w - 0.03, h - 0.03, th * 0.8);
      const front = th * 0.4;
      const R = h * 0.46;
      slab.cyl(0x8f9ba7, 0, 0, front + 0.03, R, R * 1.03, 0.1, 48, { rx: Math.PI / 2 });
      slab.cyl(0x5a6570, 0, 0, front + 0.07, R * 0.8, R * 0.8, 0.06, 48, { rx: Math.PI / 2 });
      slab.cyl(0xa6b1bb, 0, 0, front + 0.08, R * 0.55, R * 0.6, 0.07, 40, { rx: Math.PI / 2 });
      slab.cyl(0x8f9ba7, 0, 0, -front - 0.03, R, R, 0.08, 48, { rx: Math.PI / 2 });
      for (let i = 0; i < 20; i++) {
        const a = (i / 20) * Math.PI * 2;
        slab.cyl(0xd4dbe1, Math.cos(a) * R * 0.9, Math.sin(a) * R * 0.9, front + 0.1, 0.055, 0.055, 0.06, 8, { rx: Math.PI / 2 });
      }
      door.add(slab.mesh(lib.painted(0.3, 0.75)));
      const wheel = new THREE.Group();
      wheel.position.z = front + 0.24;
      const wp = new PartBuilder();
      wp.add(new THREE.TorusGeometry(0.62, 0.055, 10, 36), 0xe0b04a, 0, 0, 0);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        wp.box(0xe0b04a, Math.cos(a) * 0.36, Math.sin(a) * 0.36, 0, 0.72, 0.06, 0.06, { rz: a });
        wp.sphere(0xf4d583, Math.cos(a) * 0.74, Math.sin(a) * 0.74, 0, 0.075);
      }
      wp.cyl(0xe0b04a, 0, 0, -0.04, 0.17, 0.2, 0.24, 20, { rx: Math.PI / 2 });
      wheel.add(wp.mesh(lib.painted(0.25, 0.75)));
      door.add(wheel);

      // Clamp-on mini drill
      const drill = new THREE.Group();
      drill.position.set(1.05, -0.1, front + 0.14);
      const dp = new PartBuilder();
      dp.box(0xf07a1e, 0, 0, 0.42, 0.34, 0.32, 0.46);
      dp.box(0x23272c, 0, -0.26, 0.5, 0.12, 0.3, 0.14);
      dp.cyl(0x23272c, 0, 0, 0.72, 0.13, 0.15, 0.16, 14, { rx: Math.PI / 2 });
      dp.box(0x23272c, 0, 0.2, 0.42, 0.4, 0.08, 0.3);
      for (const s of [-1, 1]) dp.box(0xf6b04a, s * 0.24, 0, 0.18, 0.06, 0.5, 0.36);
      drill.add(dp.mesh(lib.painted(0.45, 0.3)));
      const bit = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.02, 0.34, 6), steel);
      bit.rotation.x = -Math.PI / 2;
      bit.position.z = 0.06;
      const glowMat = new THREE.MeshStandardMaterial({ color: 0x301000, emissive: 0xff7a1a, emissiveIntensity: 3 });
      const glow = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.02, 18), glowMat);
      glow.rotation.x = Math.PI / 2;
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.05, 0.02), glowMat);
      strip.position.set(0, 0.06, 0.655);
      const beaconMat = new THREE.MeshStandardMaterial({ color: 0x400808, emissive: 0xff2222, emissiveIntensity: 0 });
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), beaconMat);
      beacon.position.set(0, 0.32, 0.42);
      drill.add(bit, glow, strip, beacon);
      door.add(drill);
      visual.markerY = 0.4;
      visual.markerOffset = { x: 0, z: 1.1 };
      let angle = 0;
      let spin = 0;
      visual.update = (s, t, dt) => {
        const open = s.status === 'looted';
        const drilling = s.status === 'drilling';
        const jammed = s.status === 'jammed';
        angle = damp(angle, open ? 1.92 : 0, 1.7, dt);
        if (open && angle > 1.915) angle = 1.92;
        hinge.rotation.y = angle;
        spin = damp(spin, open ? Math.PI * 3 : 0, 2.4, dt);
        wheel.rotation.z = spin;
        drill.visible = drilling || jammed;
        drill.position.x = 1.05 + (drilling ? Math.sin(t * 91) * 0.012 : 0);
        drill.position.y = -0.1 + (drilling ? Math.sin(t * 113) * 0.012 : 0);
        if (drilling) bit.rotation.y += dt * 40;
        glowMat.emissive.setHex(jammed ? 0xff2222 : 0xff7a1a);
        glowMat.emissiveIntensity = jammed ? 1 : 2.4 + Math.sin(t * 37) * 1.2;
        beaconMat.emissiveIntensity = jammed ? (Math.sin(t * 14) > 0 ? 7 : 0.3) : 0.2;
      };
      break;
    }
    case 'back_door': {
      const bd = layout.find((b) => b.backDoor?.id === spec.id)?.backDoor;
      if (bd) buildBackDoor(lib, visual, bd);
      break;
    }
    case 'gold_stack': {
      const pallet = new GeometryBatch();
      const wood = lib.surface('wood', 0xb28a5e, 0.95);
      for (let i = 0; i < 6; i++) pallet.box(wood, 0, 0.19, -0.75 + i * 0.3, 2.2, 0.06, 0.22);
      for (const x of [-0.95, 0, 0.95]) pallet.box(wood, x, 0.08, 0, 0.16, 0.16, 1.7);
      pallet.build(group);
      const stack = new THREE.Group();
      stack.position.y = 0.22;
      const sb = new GeometryBatch();
      const layers = 5;
      for (let l = 0; l < layers; l++) {
        const nx = 6 - l;
        const nz = 3 - Math.floor(l / 2);
        for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
          const geo = new THREE.BoxGeometry(0.29, 0.17, 0.5);
          const p = geo.getAttribute('position');
          for (let k = 0; k < p.count; k++) if (p.getY(k) > 0) {
            p.setX(k, p.getX(k) * 0.72);
            p.setZ(k, p.getZ(k) * 0.86);
          }
          geo.computeVertexNormals();
          sb.add(lib.gold(), geo, (i - (nx - 1) / 2) * 0.31, 0.085 + l * 0.175, (j - (nz - 1) / 2) * 0.53, { keepUv: true });
        }
      }
      sb.build(stack);
      group.add(stack);
      visual.markerY = 1.65;
      let scale = 1;
      visual.update = (s, t, dt) => {
        const looted = s.status === 'looted';
        scale = damp(scale, looted ? 0 : 1 - clamp01(s.progress) * 0.25, looted ? 9 : 14, dt);
        stack.visible = scale > 0.03;
        stack.scale.set(0.5 + scale * 0.5, scale, 0.5 + scale * 0.5);
        stack.rotation.z = s.status === 'active' ? Math.sin(t * 34) * 0.006 : 0;
      };
      break;
    }
    case 'laptop': {
      const pb = new PartBuilder();
      // Aluminium deck with chiclet keys, glass trackpad and hinge; the lid leans back
      pb.add(new RoundedBoxGeometry(0.74, 0.026, 0.5, 3, 0.011), 0x8f979f, 0, 0.014, 0.1);
      pb.box(0x23272c, 0, 0.0268, 0.03, 0.66, 0.0015, 0.25);
      for (let r = 0; r < 6; r++) {
        if (r === 5) {
          for (const [kx, w] of [[-0.302, 0.044], [-0.252, 0.044], [-0.202, 0.044], [-0.145, 0.058], [0.02, 0.26], [0.185, 0.058], [0.242, 0.044], [0.294, 0.048]]) pb.add(new RoundedBoxGeometry(w, 0.007, 0.033, 1, 0.0025), 0x0f1113, kx, 0.031, 0.13);
        } else for (let k = 0; k < 14; k++) pb.add(new RoundedBoxGeometry(0.04, 0.007, r ? 0.033 : 0.021, 1, 0.0025), r === 0 && k === 13 ? 0xc8352a : 0x15181b, -0.301 + k * 0.0463, 0.031, -0.077 + r * 0.0412);
      }
      pb.add(new RoundedBoxGeometry(0.24, 0.0025, 0.14, 2, 0.001), 0x7d858d, 0, 0.0275, 0.25);
      pb.box(0x5c646b, 0, 0.0289, 0.303, 0.24, 0.0004, 0.0015);
      for (const sx of [-1, 1]) for (let k = 0; k < 9; k++) pb.box(0x2a2e33, sx * 0.348, 0.0272, -0.07 + k * 0.022, 0.012, 0.0006, 0.008);
      pb.cyl(0x3a4047, 0, 0.026, -0.148, 0.011, 0.011, 0.62, 14, { rz: Math.PI / 2 });
      pb.add(new RoundedBoxGeometry(0.74, 0.5, 0.014, 3, 0.006), 0x8f979f, 0, 0.276, -0.205, { rx: -0.22 });
      pb.box(0x0a0c0e, 0, 0.2775, -0.1972, 0.72, 0.48, 0.001, { rx: -0.22 });
      pb.cyl(0x2f6fff, 0, 0.5065, -0.2482, 0.0035, 0.0035, 0.002, 10, { rx: Math.PI / 2 - 0.22 });
      group.add(pb.mesh(lib.painted(0.38, 0.45)));
      const screen = lib.canvas('black-market', 1024, 672, (ctx, w, h) => {
        ctx.scale(w / 512, h / 336);
        ctx.fillStyle = '#071019';
        ctx.fillRect(0, 0, 512, 336);
        // Window chrome, side rail, then the listing
        ctx.fillStyle = '#0f1c2a';
        ctx.fillRect(0, 0, 512, 30);
        ['#ff5f57', '#febc2e', '#28c840'].forEach((c, i) => {
          ctx.fillStyle = c;
          ctx.beginPath();
          ctx.arc(16 + i * 17, 15, 5, 0, Math.PI * 2);
          ctx.fill();
        });
        ctx.fillStyle = '#06201a';
        ctx.fillRect(78, 6, 330, 18);
        ctx.fillStyle = '#7dffc0';
        ctx.font = '12px Menlo, monospace';
        ctx.fillText('lenny://blackmarket/home', 88, 19);
        ctx.fillStyle = '#0b1722';
        ctx.fillRect(0, 30, 96, 306);
        ['武器', '道具', '家', '金庫', '投資'].forEach((t, i) => {
          ctx.fillStyle = i ? '#7d93a8' : '#071019';
          if (!i) {
            ctx.fillStyle = '#46ff9c';
            ctx.fillRect(8, 42, 80, 30);
            ctx.fillStyle = '#071019';
          }
          ctx.font = '700 15px "Hiragino Sans", sans-serif';
          ctx.fillText(t, 20, 63 + i * 40);
        });
        ctx.fillStyle = '#46ff9c';
        ctx.font = "900 24px 'Arial Black', sans-serif";
        ctx.fillText('BLACK MARKET', 112, 62);
        [['サプレッサー', '$1,500'], ['ロックピック', '$900'], ['ミニドリル', '$2,800'], ['ライフル', 'ASK'], ['自動タレット', 'ASK']].forEach(([n, p], i) => {
          ctx.fillStyle = i % 2 ? '#0d1b28' : '#112334';
          ctx.fillRect(110, 78 + i * 42, 388, 36);
          ctx.fillStyle = ['#36c6ff', '#ffb52e', '#ff5a6a', '#9a7aff', '#46ff9c'][i];
          ctx.fillRect(118, 85 + i * 42, 22, 22);
          ctx.fillStyle = '#e4eef6';
          ctx.font = '700 17px "Hiragino Sans", sans-serif';
          ctx.fillText(n, 152, 102 + i * 42);
          ctx.fillStyle = '#46ff9c';
          ctx.font = '700 17px Menlo, monospace';
          ctx.fillText(p, 410, 102 + i * 42);
        });
        ctx.fillStyle = '#46ff9c';
        ctx.fillRect(110, 294, 388, 30);
        ctx.fillStyle = '#071019';
        ctx.font = '900 16px "Hiragino Sans", sans-serif';
        ctx.fillText('接続する', 270, 315);
      }, 0.95);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.69, 0.452), screen);
      m.position.set(0, 0.278, -0.1958);
      m.rotation.x = -0.22;
      group.add(m);
      visual.markerY = 1.15;
      break;
    }
    case 'fence': {
      const van = nearestProp('fence_van', spec.pos);
      group.position.set(van.pos.x, WALK_Y, van.pos.z);
      group.rotation.y = van.yaw ?? 0;
      // Local +X is the cab, -X the open cargo doors
      const pb = new PartBuilder();
      const paint = 0x39424a;
      pb.box(0x1b1f23, 0, 0.52, 0, 5.4, 0.22, 2.0);
      pb.box(paint, 1.0, 0.86, 1.02, 3.6, 0.5, 0.06);
      pb.box(paint, 1.0, 0.86, -1.02, 3.6, 0.5, 0.06);
      for (const s of [-1, 1]) pb.box(paint, -0.7, 1.45, s * 1.02, 3.7, 1.75, 0.08);
      pb.box(0x4b565f, -0.7, 2.34, 0, 3.8, 0.1, 2.12);
      pb.box(paint, 1.12, 1.45, 0, 0.08, 1.75, 2.0);
      pb.box(paint, 2.0, 1.0, 0, 1.7, 0.85, 2.08);
      pb.box(paint, 1.62, 2.0, 0, 0.98, 0.16, 1.95);
      pb.box(0x1d2a33, 1.7, 1.68, 0, 0.98, 0.6, 1.92);
      pb.box(0x223039, 2.32, 1.66, 0, 0.06, 0.62, 1.8, { rz: 0.5 });
      pb.box(0x15181b, 2.88, 0.62, 0, 0.12, 0.3, 2.1);
      for (const s of [-1, 1]) pb.box(0xfff0c4, 2.87, 0.98, s * 0.76, 0.06, 0.2, 0.34);
      for (const x of [-1.6, 1.9]) for (const s of [-1, 1]) {
        pb.cyl(0x17191c, x, 0.42, s * 0.98, 0.42, 0.42, 0.28, 18, { rx: Math.PI / 2 });
        pb.cyl(0x9aa2a8, x, 0.42, s * 1.1, 0.2, 0.2, 0.06, 12, { rx: Math.PI / 2 });
      }
      for (const s of [-1, 1]) {
        pb.box(paint, -3.0, 1.45, s * 1.42, 1.0, 1.7, 0.07, { ry: s * 0.9 });
        pb.box(0xd43b30, -2.56, 0.78, s * 0.9, 0.05, 0.26, 0.14);
      }
      // Spray-paint swoosh and cargo
      pb.box(0x2fbf71, -0.5, 1.5, 1.075, 2.6, 0.16, 0.02, { rz: 0.1 });
      for (const [x, y, z, s] of [[-1.9, 0.92, 0.5, 0.58], [-1.3, 0.92, -0.45, 0.62], [-1.9, 0.88, -0.4, 0.5], [-1.3, 1.5, -0.4, 0.5], [-0.6, 0.95, 0.4, 0.64]]) {
        pb.box(0xc1935c, x, y, z, s, s, s);
        pb.box(0xe8cf9c, x, y + s / 2, z, s + 0.01, 0.01, 0.1);
      }
      pb.capsule(0x3a4a39, -3.7, 0.26, 0.5, 0.24, 0.6, { rx: Math.PI / 2 });
      pb.capsule(0x2c3038, -3.8, 0.26, -0.4, 0.24, 0.6, { rx: Math.PI / 2, ry: 0.5 });
      pb.box(0xc1935c, -4.4, 0.32, 1.3, 0.6, 0.6, 0.6, { ry: 0.4 });
      group.add(pb.mesh(lib.painted(0.6, 0.15)));
      const inner = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.05, 0.16), lib.emissive(0x8dffbe, 1.8));
      inner.position.set(-0.9, 2.26, 0);
      group.add(inner);
      visual.markerY = 3;
      break;
    }
    case 'extract_gate': {
      group.position.y = ROAD_Y;
      // Local +Z faces back into the city; the west gate straddles an east-west boulevard
      if (Math.abs(spec.pos.x) > Math.abs(spec.pos.z)) group.rotation.y = spec.pos.x < 0 ? Math.PI / 2 : -Math.PI / 2;
      const pb = new PartBuilder();
      const pylon = nearestProp('gate_pylon', spec.pos);
      const W = Math.hypot(pylon.pos.x - spec.pos.x, pylon.pos.z - spec.pos.z);
      const H = 7.4;
      for (const s of [-1, 1]) {
        pb.box(0xd9d2c4, s * W, 0.5, 0, 1.5, 1, 1.5);
        for (const [ox, oz] of [[-0.4, -0.4], [0.4, -0.4], [-0.4, 0.4], [0.4, 0.4]]) pb.box(0x55626c, s * W + ox, H / 2, oz, 0.16, H, 0.16);
        for (let i = 0; i < 6; i++) {
          pb.box(0x55626c, s * W, 1.4 + i, 0.4, 1.05, 0.08, 0.08, { rz: i % 2 ? 0.8 : -0.8 });
          pb.box(0x55626c, s * W, 1.4 + i, -0.4, 1.05, 0.08, 0.08, { rz: i % 2 ? 0.8 : -0.8 });
        }
      }
      for (const [oy, oz] of [[0, -0.4], [0, 0.4], [1, -0.4], [1, 0.4]]) pb.box(0x55626c, 0, H - 0.4 + oy, oz, W * 2 + 1, 0.16, 0.16);
      for (let i = 0; i < 18; i++) pb.box(0x55626c, -W + 0.55 + i * 1.04, H + 0.1, 0.4, 0.08, 1.4, 0.08, { rz: i % 2 ? 0.8 : -0.8 });
      group.add(pb.mesh(lib.painted(0.55, 0.45)));
      const sw = 13;
      const sh = 1.9;
      const board = new GeometryBatch();
      board.box(lib.flat(0xf4f0e4, 0.6), 0, H + 0.2, 0.62, sw + 0.3, sh + 0.3, 0.14);
      board.add(lib.sign('HOME / RETURN', { width: sw, height: sh, background: '#0b6b4a', color: '#ffffff', border: '#eafff5', glow: '#4effb4', emissive: 0.9 }), new THREE.PlaneGeometry(sw, sh), 0, H + 0.2, 0.7, { keepUv: true, cast: false });
      board.build(group);
      // Painted run-up arrows
      const mint = lib.overlay(lib.emissive(0x3fe0a8, 0.55), 3);
      const run = new GeometryBatch();
      for (let i = 0; i < 4; i++) for (const s of [-1, 1]) {
        const geo = new THREE.PlaneGeometry(3.2, 0.55);
        geo.rotateX(-Math.PI / 2);
        run.add(mint, geo, s * 1.2, 0.03, 2.4 + i * 2.1, { ry: -s * 0.6, cast: false });
      }
      run.build(group);
      const chevrons: THREE.MeshStandardMaterial[] = [];
      for (let i = 0; i < 5; i++) {
        const mat = new THREE.MeshStandardMaterial({ color: 0x0c3b2c, emissive: 0x45ffb5, emissiveIntensity: 1 });
        chevrons.push(mat);
        const cp = new GeometryBatch();
        for (const s of [-1, 1]) {
          // Side pylons: stacked upward chevrons; header: lane arrows
          for (const k of [-1, 1]) cp.box(mat, s * W + k * 0.24, 1.4 + i * 1.0, 0.56, 0.62, 0.15, 0.08, { rz: -k * 0.7, cast: false });
          if (i < 2) for (const k of [-1, 1]) cp.box(mat, s * (2 + i * 3) + k * 0.26, H - 0.98, 0.5, 0.72, 0.16, 0.08, { rz: k * 0.75, cast: false });
        }
        cp.build(group);
      }
      visual.markerY = 3;
      visual.update = (_s, t) => {
        chevrons.forEach((m, i) => {
          m.emissiveIntensity = 0.5 + 3 * Math.pow(0.5 + 0.5 * Math.sin(t * 4 - i * 1.1), 3);
        });
      };
      break;
    }
  }
  return visual;
}

/* ------------------------------------------------------------------ */
/* Safehouse gear wall                                                 */
/* ------------------------------------------------------------------ */

/** Every purchasable item hangs in its own slot; unowned gear shows as a dark silhouette. */
class GearRack {
  readonly group = new THREE.Group();
  private readonly slots: Array<{ mesh: THREE.Mesh; real: THREE.Material; owned: (p: PlayerState) => boolean; state: boolean | null }> = [];
  private readonly ghost: THREE.Material;

  constructor(lib: MaterialLibrary, prop: InteriorPropSpec) {
    this.group.position.set(prop.pos.x, prop.pos.y, prop.pos.z - prop.size.z / 2 + 0.17);
    this.ghost = lib.flat(0x46525c, 1);
    const metal = lib.painted(0.38, 0.5);
    const cloth = lib.painted(0.8, 0.05);
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, scale: number, yaw: number, owned: (p: PlayerState) => boolean): void => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, 0);
      mesh.rotation.y = yaw;
      mesh.scale.setScalar(scale);
      mesh.castShadow = true;
      this.group.add(mesh);
      this.slots.push({ mesh, real: mat, owned, state: null });
    };
    const made = (fn: (pb: PartBuilder) => void): THREE.BufferGeometry => {
      const pb = new PartBuilder();
      fn(pb);
      return pb.build();
    };
    const tool = (id: PlayerState['ownedTools'][number]) => (p: PlayerState): boolean => p.ownedTools.includes(id);
    const side = Math.PI / 2;
    // Guns lie along the wall, muzzles to the left
    add(buildShotgun(), metal, -0.55, 0.88, 1.4, side, (p) => p.ownedWeapons.includes('shotgun'));
    add(buildRifle(), metal, 0.98, 0.9, 1.4, side, (p) => p.ownedWeapons.includes('rifle'));
    add(buildSmg(), metal, 0.62, 0.42, 1.8, side, (p) => p.ownedWeapons.includes('smg'));
    add(buildPistol(), metal, -1.0, 0.48, 1.9, side, (p) => p.ownedWeapons.includes('pistol'));
    add(buildSuppressor(), metal, 0.18, 0.18, 2.2, side, tool('suppressor'));
    // Lockpick roll
    add(made((pb) => {
      pb.box(0x5a3b26, 0, 0, 0, 0.56, 0.36, 0.03);
      for (let i = 0; i < 6; i++) {
        pb.box(0xd4dadf, -0.2 + i * 0.08, 0.02, 0.025, 0.018, 0.24 - (i % 3) * 0.03, 0.012);
        pb.box(0x2b3138, -0.2 + i * 0.08, -0.1, 0.028, 0.034, 0.1, 0.018);
      }
    }), cloth, -1.35, 0.06, 1, 0, tool('lockpick'));
    const drill = (body: number, quiet: boolean): THREE.BufferGeometry => made((pb) => {
      const rz = Math.PI / 2;
      pb.box(body, 0, 0, 0, 0.36, 0.17, 0.13);
      pb.box(0x23272c, 0.08, -0.17, 0, 0.1, 0.22, 0.1, { rz: 0.15 });
      pb.box(0x23272c, 0.11, -0.3, 0, 0.2, 0.09, 0.13);
      pb.cyl(0x3a4148, -0.23, 0, 0, 0.055, 0.075, 0.11, 14, { rz });
      pb.cyl(0xc9d2d8, -0.37, 0, 0, 0.016, 0.016, 0.2, 8, { rz });
      if (quiet) {
        pb.cyl(0x23272c, -0.05, 0, 0, 0.105, 0.105, 0.18, 18, { rz });
        for (let i = 0; i < 3; i++) pb.cyl(0x36c6ff, -0.1 + i * 0.05, 0, 0, 0.108, 0.108, 0.012, 18, { rz });
      }
    });
    add(drill(0xf07a1e, false), metal, -0.6, 0.12, 1.05, 0, tool('mini_drill'));
    add(drill(0x2f6f86, true), metal, 0.95, 0.12, 1.05, 0, tool('quiet_drill'));
    // Consumables on the lower ledge
    add(made((pb) => {
      for (let i = 0; i < 5; i++) pb.add(new THREE.TorusGeometry(0.11, 0.012, 6, 22), 0xf7f7f2, -0.12 + i * 0.06, 0, i * 0.012, { rz: i });
      pb.box(0xf7f7f2, 0.1, -0.13, 0.03, 0.035, 0.16, 0.012);
    }), cloth, 1.45, 0.08, 1.15, 0, (p) => p.zipTieCount > 0);
    add(made((pb) => {
      for (const o of [-0.16, 0.16]) {
        pb.cyl(0x4e5b3c, o, 0, 0, 0.07, 0.07, 0.26, 16);
        pb.cyl(0xe8e1d1, o, 0.02, 0, 0.072, 0.072, 0.05, 16);
        pb.cyl(0x9aa4ad, o, 0.16, 0, 0.03, 0.045, 0.07, 12);
        pb.box(0x9aa4ad, o + 0.05, 0.13, 0, 0.02, 0.16, 0.03, { rz: -0.2 });
        pb.add(new THREE.TorusGeometry(0.03, 0.007, 6, 14), 0xd9b04c, o - 0.06, 0.18, 0);
      }
    }), cloth, 1.36, -0.62, 1.15, 0, (p) => p.smokeCount > 0);
    add(made((pb) => {
      pb.box(0x2f3a45, 0, 0, 0, 0.52, 0.62, 0.12);
      for (const s of [-1, 1]) pb.box(0x2f3a45, s * 0.19, 0.38, 0, 0.12, 0.2, 0.1);
      for (let i = 0; i < 3; i++) pb.box(0x202830, -0.15 + i * 0.15, -0.16, 0.08, 0.12, 0.2, 0.05);
      pb.box(0x46545f, 0, 0.12, 0.066, 0.4, 0.2, 0.02);
    }), cloth, -1.28, -0.5, 0.92, 0, (p) => p.armor > 0);
    add(made((pb) => {
      pb.capsule(0x4e5b3c, 0, 0, 0.05, 0.19, 0.52, { rz: Math.PI / 2 });
      for (const s of [-1, 1]) pb.cyl(0x2c3324, s * 0.19, 0, 0.05, 0.197, 0.197, 0.05, 16, { rz: Math.PI / 2 });
      pb.add(new THREE.TorusGeometry(0.13, 0.014, 6, 16, Math.PI), 0x2c3324, 0, 0.16, 0.1);
      pb.box(0xd8b25a, 0, 0.19, 0.05, 0.6, 0.014, 0.02);
    }), cloth, 0.12, -0.62, 1.1, 0, (p) => p.maxLootWeight > 40);
    add(made((pb) => {
      pb.box(0xf4f6f7, 0, 0, 0, 0.36, 0.28, 0.14);
      pb.box(0xd32f3a, 0, 0, 0.075, 0.18, 0.055, 0.01);
      pb.box(0xd32f3a, 0, 0, 0.075, 0.055, 0.18, 0.01);
      pb.add(new THREE.TorusGeometry(0.06, 0.013, 6, 14, Math.PI), 0x59646f, 0, 0.14, 0);
    }), cloth, 0.86, -0.66, 1, 0, (p) => p.medkitCount > 0);
  }

  update(p: PlayerState): void {
    for (const s of this.slots) {
      const owned = s.owned(p);
      if (owned === s.state) continue;
      s.state = owned;
      s.mesh.material = owned ? s.real : this.ghost;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Laundromat drums                                                    */
/* ------------------------------------------------------------------ */

/** Tumbling loads behind the porthole doors. */
class WasherDrums {
  readonly mesh: THREE.InstancedMesh;
  private readonly spots: Array<{ x: number; y: number; z: number; speed: number }> = [];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly axis = new THREE.Vector3(0, 0, 1);
  private readonly p = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly tint = new THREE.Color();

  constructor(lib: MaterialLibrary, props: readonly InteriorPropSpec[]) {
    for (const p of props) {
      if (p.kind !== 'washer') continue;
      const n = Math.round(p.size.x / WASHER_PITCH);
      for (let i = 0; i < n; i++) {
        this.spots.push({
          x: p.pos.x + (i - (n - 1) / 2) * WASHER_PITCH,
          y: p.pos.y - p.size.y / 2 + 0.56,
          z: p.pos.z + p.size.z / 2 + 0.012,
          speed: i % 4 === 3 ? 0.7 : 4 + ((i * 7) % 5) * 1.4
        });
      }
    }
    const pb = new PartBuilder();
    const facing = { rx: Math.PI / 2 };
    pb.cyl(0x86cfe0, 0, 0, 0, 0.32, 0.32, 0.008, 30, facing);
    for (let i = 0; i < 3; i++) pb.box(0xdff6fb, Math.cos(i * 2.094) * 0.2, Math.sin(i * 2.094) * 0.2, 0.012, 0.24, 0.05, 0.016, { rz: i * 2.094 });
    const load = [0xffffff, 0xf2566b, 0xf7c948, 0x3b82c4, 0xffffff, 0x7bd389];
    for (let i = 0; i < 6; i++) pb.sphere(load[i], Math.cos(i * 0.62 - 2.4) * 0.18, Math.sin(i * 0.62 - 2.4) * 0.18, 0.012, 0.105, 1, 0.85, 0.22, 10);
    for (let i = 0; i < 9; i++) pb.sphere(0xffffff, Math.cos(i * 0.4 + 0.3) * 0.25, Math.sin(i * 0.4 + 0.3) * 0.25, 0.016, 0.036, 1, 1, 0.4, 6);
    this.mesh = new THREE.InstancedMesh(pb.build(), lib.painted(0.25, 0.05), Math.max(1, this.spots.length));
    this.mesh.count = this.spots.length;
    this.mesh.frustumCulled = false;
    this.spots.forEach((_, i) => this.mesh.setColorAt(i, this.tint.setHSL(0.5 + (i % 3) * 0.03, 0.35, 0.86)));
    this.update(0);
  }

  update(t: number): void {
    this.spots.forEach((s, i) => {
      this.m.compose(this.p.set(s.x, s.y, s.z), this.q.setFromAxisAngle(this.axis, -t * s.speed - i), this.one);
      this.mesh.setMatrixAt(i, this.m);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/* ------------------------------------------------------------------ */
/* VELVET PALM: lounge front, bar, booths and the little stage         */
/* ------------------------------------------------------------------ */

const VELVET = { rose: 0xff3f8e, amber: 0xffa24a, wine: 0x5c1230, plum: 0x1a0c16, blush: 0xff8fb8 } as const;
const velvet = (lib: MaterialLibrary, color: number): THREE.MeshStandardMaterial =>
  lib.material(`velvet:${color}`, () => {
    const mat = new THREE.MeshPhysicalMaterial({ color, roughness: 0.82, sheen: 1, sheenRoughness: 0.38, sheenColor: new THREE.Color(color).lerp(new THREE.Color(0xffb0c8), 0.45) });
    return mat;
  });

/** Glass tubing bent along points in the local XY plane. */
function neonTube(batch: GeometryBatch, mat: THREE.Material, pts: ReadonlyArray<readonly [number, number]>, z: number, r: number, closed = false): void {
  const curve = new THREE.CatmullRomCurve3(pts.map(([x, y]) => new THREE.Vector3(x, y, 0)), closed, 'catmullrom', 0.5);
  batch.add(mat, new THREE.TubeGeometry(curve, pts.length * 7, r, 7, closed), 0, 0, z, { cast: false });
}

/** Champagne coupe with rising bubbles, `s` metres tall, standing on (x, y). */
function neonCoupe(lib: MaterialLibrary, batch: GeometryBatch, x: number, y: number, z: number, s: number): void {
  const rose = lib.neon(VELVET.rose, 3.4, 1.7);
  const amber = lib.neon(VELVET.amber, 3.2, 1.6);
  const at = (pts: Array<[number, number]>): Array<[number, number]> => pts.map(([px, py]) => [x + px * s, y + py * s]);
  neonTube(batch, rose, at([[-0.42, 0.98], [-0.36, 0.7], [-0.18, 0.55], [0, 0.5], [0.18, 0.55], [0.36, 0.7], [0.42, 0.98]]), z, 0.022 * s);
  batch.box(rose, x, y + 0.98 * s, z, 0.86 * s, 0.035 * s, 0.035 * s, { cast: false });
  batch.box(rose, x, y + 0.26 * s, z, 0.035 * s, 0.5 * s, 0.035 * s, { cast: false });
  batch.box(rose, x, y + 0.01 * s, z, 0.46 * s, 0.035 * s, 0.035 * s, { cast: false });
  batch.box(amber, x, y + 0.82 * s, z, 0.68 * s, 0.028 * s, 0.03 * s, { cast: false });
  for (const [bx, by, r] of [[-0.12, 1.13, 0.045], [0.1, 1.24, 0.06], [-0.02, 1.42, 0.04], [0.2, 1.48, 0.03]]) batch.add(amber, new THREE.TorusGeometry(r * s, 0.012 * s, 6, 18), x + bx * s, y + by * s, z, { cast: false });
}

const heartCurve = (s: number, x = 0, y = 0): Array<[number, number]> =>
  Array.from({ length: 22 }, (_, i) => {
    const a = (i / 22) * TAU;
    return [x + (s * 16 * Math.sin(a) ** 3) / 17, y + (s * (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a))) / 17];
  });

/** Dark lacquered front under rose and amber tubing. Local +Z points out of the facade. */
function dressVelvetFront(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, b: EnterableBuildingSpec, length: number, fasciaY: number, fasciaH: number, signW: number, signH: number): void {
  const rose = lib.neon(VELVET.rose, 3.2, 1.5);
  const amber = lib.neon(VELVET.amber, 2.8, 1.4);
  const gold = lib.gold();
  const half = length / 2;
  // Tubes run the length of the fascia, round the signboard and down both corners
  for (const [y, mat] of [[fasciaY + fasciaH / 2 + 0.06, rose], [fasciaY - fasciaH / 2 - 0.09, amber]] as const) batch.box(mat, 0, y, 0.66, length + 0.9, 0.06, 0.06, { cast: false });
  for (const s of [-1, 1]) {
    batch.box(rose, 0, fasciaY + s * (signH / 2 + 0.12), 0.75, signW + 0.34, 0.045, 0.045, { cast: false });
    batch.box(rose, s * (signW / 2 + 0.15), fasciaY, 0.75, 0.045, signH + 0.28, 0.045, { cast: false });
    for (const [o, mat] of [[0.42, rose], [0.2, amber]] as const) batch.box(mat, s * (half + o), b.height / 2 - 0.3, 0.46, 0.06, b.height - 1.1, 0.06, { cast: false });
    neonCoupe(lib, batch, s * (signW / 2 + 2.1), fasciaY - 0.52, 0.72, 0.74);
    // Gold fins between the windows, each washed from the pavement
    for (const x of [3.6, 7.5, 11.4, 15.3, 18.6]) {
      batch.box(gold, s * x, 2.0, 0.36, 0.07, 3.7, 0.16);
      batch.box(lib.emissive(VELVET.blush, 1.5), s * x, 0.16, 0.5, 0.3, 0.05, 0.1, { cast: false });
    }
  }
  // Porte-cochère: velvet-dark canopy with a bulb-lit soffit on brass poles
  batch.box(lib.lacquer(VELVET.plum), 0, 3.28, 1.55, 6.6, 0.3, 2.9);
  batch.box(gold, 0, 3.12, 3.02, 6.7, 0.06, 0.06);
  batch.box(rose, 0, 3.28, 3.03, 6.5, 0.08, 0.05, { cast: false });
  for (const s of [-1, 1]) {
    batch.box(rose, s * 3.33, 3.28, 1.55, 0.05, 0.08, 2.8, { cast: false });
    batch.cyl(gold, s * 3.05, 1.6, 2.78, 0.055, 0.055, 3.1, 16);
    batch.cyl(gold, s * 3.05, 0.1, 2.78, 0.16, 0.2, 0.14, 20);
  }
  const bulbs = chaseMaterials(lib);
  for (let i = 0; i < 11; i++) for (let k = 0; k < 4; k++) batch.add(bulbs[(i + k) % 3], new THREE.SphereGeometry(0.05, 10, 7), -2.9 + i * 0.58, 3.1, 0.5 + k * 0.72, { cast: false });
  // Wine-red runner between rope stanchions
  batch.ground(lib.overlay(velvet(lib, VELVET.wine), 2), -1.5, 1.5, 0.35, 5.2, WALK_Y + 0.018);
  for (const s of [-1, 1]) {
    batch.ground(lib.overlay(lib.flat(0xc9983a, 0.4, 0.6), 3), s > 0 ? 1.42 : -1.5, s > 0 ? 1.5 : -1.42, 0.35, 5.2, WALK_Y + 0.022);
    for (const z of [3.5, 5.1]) {
      batch.cyl(gold, s * 1.95, WALK_Y + 0.5, z, 0.03, 0.03, 0.96, 12);
      batch.cyl(gold, s * 1.95, WALK_Y + 0.03, z, 0.15, 0.17, 0.05, 22);
      batch.add(gold, new THREE.SphereGeometry(0.055, 14, 10), s * 1.95, WALK_Y + 1.02, z);
    }
    const rope = new THREE.CatmullRomCurve3([new THREE.Vector3(s * 1.95, WALK_Y + 0.9, 3.5), new THREE.Vector3(s * 1.95, WALK_Y + 0.62, 4.3), new THREE.Vector3(s * 1.95, WALK_Y + 0.9, 5.1)]);
    batch.add(velvet(lib, 0x9c1740), new THREE.TubeGeometry(rope, 16, 0.032, 8), 0, 0, 0);
    // Glass menu case beside the door
    parts.box(0xc9983a, s * 3.0, 1.55, 0.34, 0.74, 1.02, 0.08);
    batch.add(lib.canvas(`velvet-menu:${s}`, 256, 360, (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#2a0c1e');
      g.addColorStop(1, '#12060d');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ff9cc2';
      ctx.font = 'italic 800 34px "Snell Roundhand", Georgia, serif';
      ctx.fillText('Velvet Palm', w / 2, 52);
      ctx.fillStyle = '#ffd9a0';
      ctx.font = '600 20px "Hiragino Mincho ProN", serif';
      const lines = s < 0 ? ['レイナ', 'ミユ', 'カレン', '', '本日出勤'] : ['カクテル', 'シャンパン', 'ドンペリ', '', '20:00 - LATE'];
      lines.forEach((l, i) => ctx.fillText(l, w / 2, 118 + i * 46));
      ctx.strokeStyle = '#c9983a';
      ctx.lineWidth = 3;
      ctx.strokeRect(12, 12, w - 24, h - 24);
    }, 0.55), new THREE.PlaneGeometry(0.64, 0.9), s * 3.0, 1.55, 0.386, { keepUv: true, cast: false });
  }
  // Roofline palm beside the sign
  neonPalm(lib, batch, -half + 2.6, b.height + 0.9, -0.2, 0.62);
  neonPalm(lib, batch, half - 2.6, b.height + 0.9, -0.2, 0.62);
}

/** Customers' side is local +Z. */
function buildVelvetBar(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, p: InteriorPropSpec): void {
  const { x: w, y: h, z: d } = p.size;
  const gold = lib.gold();
  fixture(batch, parts, p.pos.x, p.pos.y - h / 2, p.pos.z, Math.PI, () => {
    batch.box(lib.lacquer(VELVET.plum), 0, (h - 0.1) / 2, -0.04, w - 0.1, h - 0.1, d - 0.28);
    batch.add(lib.surface('marble', 0x2c1a26, 0.12), new RoundedBoxGeometry(w, 0.09, d, 3, 0.035), 0, h - 0.045, 0);
    batch.box(gold, 0, h - 0.045, d / 2 + 0.002, w - 0.12, 0.022, 0.012, { cast: false });
    // Deep-buttoned velvet front between gold reveals, lit from under the top and along the kick
    const n = Math.round(w / 1.0);
    const pitch = (w - 0.3) / n;
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * pitch;
      batch.add(velvet(lib, 0x7a1a3e), new RoundedBoxGeometry(pitch - 0.05, h - 0.42, 0.13, 4, 0.06), x, h * 0.5 + 0.02, d / 2 - 0.19);
      for (const [bx, by] of [[-0.22, 0.2], [0.22, 0.2], [0, 0], [-0.22, -0.2], [0.22, -0.2]]) batch.add(gold, new THREE.SphereGeometry(0.014, 8, 6), x + bx, h * 0.5 + by, d / 2 - 0.122, { cast: false });
      batch.box(gold, x + pitch / 2, h * 0.5, d / 2 - 0.16, 0.025, h - 0.3, 0.1, { cast: false });
    }
    batch.box(lib.emissive(VELVET.amber, 2.2), 0, h - 0.13, d / 2 - 0.1, w - 0.3, 0.025, 0.05, { cast: false });
    batch.box(lib.emissive(VELVET.rose, 2.4), 0, 0.09, d / 2 - 0.18, w - 0.3, 0.03, 0.05, { cast: false });
    batch.cyl(gold, 0, 0.24, d / 2 + 0.12, 0.026, 0.026, w - 0.5, 12, { rz: Math.PI / 2 });
    for (let i = 0; i < 9; i++) batch.cyl(gold, (i - 4) * (w - 0.8) / 8, 0.16, d / 2 + 0.06, 0.014, 0.014, 0.2, 8, { rx: 0.7 });

    // Table top: candle lamps, coupes, ice buckets with champagne, roses. The middle stays clear for the guest's own glass.
    for (const x of [-6.7, -4.1, -1.35, 1.35, 4.1, 6.7]) {
      batch.cyl(gold, x, h + 0.02, -0.08, 0.055, 0.065, 0.04, 18);
      batch.cyl(lib.glass(0xffc690, 0.4, 0.8), x, h + 0.11, -0.08, 0.05, 0.042, 0.15, 18, { cast: false });
      batch.add(lib.emissive(0xffb04a, 3.4), new THREE.SphereGeometry(0.018, 8, 8).scale(1, 2, 1), x, h + 0.1, -0.08, { cast: false });
    }
    const coupe = (x: number, z: number, drink: number): void => {
      const crystal = lib.glass(0xf6eef2, 0.3, 1.2);
      batch.add(crystal, lathe([[0.034, 0], [0.006, 0.008], [0.005, 0.09], [0.02, 0.1], [0.047, 0.122], [0.052, 0.15]], 20), x, h, z, { cast: false });
      batch.add(lib.liquid(drink, 0.9), lathe([[0, 0.104], [0.02, 0.104], [0.044, 0.124], [0.047, 0.135], [0, 0.136]], 18), x, h, z, { cast: false });
    };
    ([[-5.9, 0.28, 0xffc46a], [-5.62, 0.22, 0xff7aa8], [-2.9, 0.3, 0xff5a7a], [-0.5, -0.22, 0xffd88a], [3.1, 0.26, 0x7ad8ff], [5.5, 0.3, 0xffc46a], [5.78, 0.22, 0xffc46a], [7.3, 0.18, 0xff7aa8]] as const).forEach(([x, z, c]) => coupe(x, z, c));
    for (const x of [-5.15, 5.05]) {
      batch.cyl(lib.chrome(0.18), x, h + 0.13, -0.05, 0.14, 0.105, 0.26, 26);
      for (let i = 0; i < 7; i++) batch.add(lib.glass(0xe8f6ff, 0.5, 1.2), new RoundedBoxGeometry(0.055, 0.055, 0.055, 2, 0.012), x + Math.cos(i * 0.9) * 0.085, h + 0.25, -0.05 + Math.sin(i * 0.9) * 0.085, { rx: i, ry: i * 2, cast: false });
      parts.add(lathe([[0, 0], [0.046, 0.005], [0.047, 0.2], [0.032, 0.255], [0.017, 0.29], [0.015, 0.33]], 20), 0x16321f, x + 0.02, h + 0.14, -0.05, { rz: 0.26 });
      parts.add(lathe([[0.0175, 0], [0.016, 0.07], [0.021, 0.075], [0.021, 0.1], [0, 0.104]], 16), 0xe9dcb4, x - 0.062, h + 0.448, -0.05, { rz: 0.26 });
      parts.add(lathe([[0.049, 0], [0.049, 0.075]], 20), 0xf4efe2, x - 0.008, h + 0.245, -0.05, { rz: 0.26 });
    }
    for (const x of [-7.4, 2.35, -2.3]) {
      batch.add(lib.glass(0xffd8e6, 0.4, 1), lathe([[0.04, 0], [0.05, 0.03], [0.03, 0.1], [0.045, 0.16]], 18), x, h, -0.18, { cast: false });
      for (let i = 0; i < 6; i++) {
        const a = i * 1.05;
        parts.cyl(0x2f6a3a, x + Math.cos(a) * 0.02, h + 0.17, -0.18 + Math.sin(a) * 0.02, 0.004, 0.004, 0.18, 5, { rx: Math.sin(a) * 0.3, rz: -Math.cos(a) * 0.3 });
        parts.sphere(i % 2 ? 0xd81e50 : 0xff8fae, x + Math.cos(a) * 0.058, h + 0.265 + (i % 2) * 0.02, -0.18 + Math.sin(a) * 0.058, 0.032, 1, 0.9, 1, 10);
      }
    }
    // Low-backed stools in two-tone velvet, leaving the guest's own place open in the middle
    for (const x of [-6.9, -5.3, -3.7, -2.1, 2.1, 3.7, 5.3, 6.9]) {
      const z = d / 2 + 0.62;
      batch.cyl(gold, x, 0.03, z, 0.2, 0.23, 0.05, 26);
      batch.cyl(gold, x, 0.36, z, 0.03, 0.03, 0.66, 14);
      batch.add(gold, new THREE.TorusGeometry(0.16, 0.012, 8, 26), x, 0.28, z, { rx: Math.PI / 2 });
      batch.cyl(velvet(lib, 0xa42456), x, 0.74, z, 0.22, 0.2, 0.12, 28);
      const back = new THREE.TorusGeometry(0.21, 0.055, 10, 24, Math.PI);
      back.rotateX(Math.PI / 2);
      batch.add(velvet(lib, 0xa42456), back, x, 0.93, z);
      for (const a of [0.35, Math.PI / 2, Math.PI - 0.35]) batch.cyl(gold, x + Math.cos(a) * 0.21, 0.85, z + Math.sin(a) * 0.21, 0.01, 0.01, 0.16, 8);
    }
  });
}

/** Wall of backlit spirits. Local +Z faces the room. */
function buildBottleShelf(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, p: InteriorPropSpec): void {
  const { x: w, y: h, z: d } = p.size;
  const gold = lib.gold();
  const rnd = createRng(2207);
  fixture(batch, parts, p.pos.x, p.pos.y - h / 2, p.pos.z, Math.PI, () => {
    batch.box(lib.lacquer(0x1f0d19), 0, h / 2, -d / 2 + 0.05, w, h, 0.1);
    batch.box(lib.lacquer(0x1f0d19), 0, 0.42, 0, w, 0.84, d);
    batch.box(lib.surface('marble', 0x2c1a26, 0.15), 0, 0.86, 0, w + 0.06, 0.05, d + 0.04);
    for (let i = 0; i < 10; i++) {
      batch.box(gold, -w / 2 + 0.75 + i * 1.5, 0.43, d / 2 + 0.006, 1.38, 0.7, 0.012, { cast: false });
      batch.box(lib.lacquer(0x34142a), -w / 2 + 0.75 + i * 1.5, 0.43, d / 2 + 0.014, 1.33, 0.65, 0.012, { cast: false });
    }
    // Five bays: outer pairs amber, centre rose
    const bays = 5;
    const bw = (w - 0.3) / bays;
    const tones = [0x8f2b4e, 0xb9652a, 0xc22f6c, 0xb9652a, 0x8f2b4e];
    const glowFace = (i: number): THREE.MeshStandardMaterial =>
      lib.canvas(`velvet-glow:${i}`, 64, 128, (ctx, cw, ch) => {
        const hex = `#${tones[i].toString(16).padStart(6, '0')}`;
        ctx.fillStyle = '#160812';
        ctx.fillRect(0, 0, cw, ch);
        const g = ctx.createRadialGradient(cw / 2, ch * 0.5, 4, cw / 2, ch * 0.5, ch * 0.62);
        g.addColorStop(0, hex);
        g.addColorStop(1, '#2a0d1c');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, cw, ch);
      }, 1.0);
    const spirits = [0xd98a2b, 0x8f3d10, 0x2f9d5c, 0x2b7fd0, 0xe8e0ea, 0xc4244e, 0xf0c04a, 0x7a3fb8, 0x38c4c0];
    const shapes: Outline[] = [
      [[0, 0], [0.042, 0.004], [0.044, 0.2], [0.03, 0.235], [0.014, 0.255], [0.013, 0.33], [0, 0.33]],
      [[0, 0], [0.055, 0.004], [0.06, 0.1], [0.05, 0.16], [0.018, 0.19], [0.016, 0.25], [0, 0.25]],
      [[0, 0], [0.034, 0.004], [0.036, 0.25], [0.015, 0.3], [0.013, 0.37], [0, 0.37]],
      [[0, 0], [0.05, 0.004], [0.052, 0.15], [0.02, 0.2], [0.018, 0.28], [0, 0.28]]
    ];
    for (let i = 0; i < bays; i++) {
      const cx = (i - (bays - 1) / 2) * bw;
      batch.add(glowFace(i), new THREE.PlaneGeometry(bw - 0.12, h - 1.0), cx, 0.9 + (h - 1.0) / 2, -d / 2 + 0.108, { keepUv: true, cast: false });
      for (let r = 0; r < 4; r++) {
        const y = 0.9 + r * 0.51;
        if (r) batch.box(lib.glass(0xffd9c0, 0.34, 1.1), cx, y - 0.012, -0.02, bw - 0.12, 0.022, d - 0.28, { cast: false });
        batch.box(lib.emissive(i === 2 ? 0xff5f9c : 0xffb060, 1.7), cx, y + 0.004, -d / 2 + 0.14, bw - 0.2, 0.014, 0.03, { cast: false });
        const count = 15;
        for (let k = 0; k < count; k++) {
          if (rnd() < 0.08) continue;
          const x = cx + ((k + 0.5) / count - 0.5) * (bw - 0.24);
          const c = spirits[Math.floor(rnd() * spirits.length)];
          const shape = shapes[(k + r + i) % 4];
          const sy = 0.94 + rnd() * 0.2;
          const z = 0.02 + (k % 2) * 0.1;
          const labelR = Math.max(shape[1][0], shape[2][1] < 0.14 ? shape[2][0] : 0) + 0.003;
          const top = shape[shape.length - 1][1] * sy;
          batch.add(lib.material(`spirit:${c}`, () => new THREE.MeshPhysicalMaterial({ color: c, emissive: c, emissiveIntensity: 0.42, roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.05 })), lathe(shape, 12).scale(1, sy, 1), x, y, z, { cast: false });
          parts.cyl(k % 3 ? 0xd8a83a : 0x17100f, x, y + top + 0.012, z, 0.016, 0.016, 0.034, 10);
          parts.cyl([0xf4ead2, 0x1c1418, 0xe8cf96][(k + i) % 3], x, y + 0.085 * sy, z, labelR, labelR, 0.055, 14);
        }
      }
      batch.box(gold, cx - bw / 2, 0.88 + (h - 0.95) / 2, 0, 0.06, h - 0.92, d - 0.06);
    }
    batch.box(gold, w / 2 - 0.15, 0.88 + (h - 0.95) / 2, 0, 0.06, h - 0.92, d - 0.06);
    batch.box(lib.lacquer(0x1f0d19), 0, h + 0.05, 0, w + 0.1, 0.16, d + 0.06);
    batch.box(gold, 0, h - 0.02, d / 2 + 0.02, w + 0.1, 0.03, 0.03, { cast: false });
    // Script sign and heart over the middle bay
    const sign: SignStyle = { ...ENTERABLE_SIGNS.girls_bar, width: 5.6, height: 0.92 };
    parts.box(0x12060d, 0, h + 0.74, -0.1, 5.9, 1.1, 0.1);
    wallSign(lib, batch, 'Velvet Palm', sign, 0, h + 0.74, -0.045, 0);
    for (const s of [-1, 1]) neonTube(batch, lib.neon(VELVET.rose, 3, 2.2), heartCurve(0.36, s * 3.75, h + 0.74), -0.05, 0.022, true);
  });
}

/** Deep horseshoe of channelled velvet round a cocktail table, open towards local +X. */
function buildBooth(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, p: InteriorPropSpec, yaw: number): void {
  const { x: w, z: d } = p.size;
  const gold = lib.gold();
  const plush = velvet(lib, p.color);
  // Half-capsule outline `inset` metres inside the footprint
  const outline = (inset: number): THREE.Vector2[] => {
    const r = d / 2 - inset;
    const cx = -w / 2 + d / 2;
    const pts = [new THREE.Vector2(w / 2, -r)];
    for (let i = 0; i <= 20; i++) {
      const a = -Math.PI / 2 - (i / 20) * Math.PI;
      pts.push(new THREE.Vector2(cx + Math.cos(a) * r, Math.sin(a) * r));
    }
    pts.push(new THREE.Vector2(w / 2, r));
    return pts;
  };
  const band = (a: number, b: number, y0: number, y1: number, bevel: number, mat: THREE.Material): void => {
    const shape = new THREE.Shape([...outline(a + bevel), ...outline(b - bevel).reverse()]);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: y1 - y0 - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 4, curveSegments: 4 });
    geo.rotateX(Math.PI / 2);
    batch.add(mat, geo, 0, y1 - bevel, 0);
  };
  fixture(batch, parts, p.pos.x, WALK_Y, p.pos.z, yaw, () => {
    band(0.06, 0.8, 0.02, 0.14, 0, lib.lacquer(VELVET.plum));
    band(0.16, 0.86, 0.12, 0.46, 0.05, plush);
    band(0.0, 0.2, 0.06, 1.02, 0.06, plush);
    // Channels: upright rolls round the inside of the back
    const path = outline(0.24);
    const curve = new THREE.CurvePath<THREE.Vector2>();
    for (let i = 1; i < path.length; i++) curve.add(new THREE.LineCurve(path[i - 1], path[i]));
    const length = curve.getLength();
    const rolls = Math.round(length / 0.19);
    for (let i = 0; i < rolls; i++) {
      const q = curve.getPointAt((i + 0.5) / rolls);
      batch.add(plush, new THREE.CapsuleGeometry(0.088, 0.38, 5, 12), q.x, 0.72, -q.y);
    }
    const rim = outline(0.1).map((q) => new THREE.Vector3(q.x, 1.045, -q.y));
    batch.add(gold, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rim, false, 'catmullrom', 0.1), 70, 0.016, 8), 0, 0, 0);
    const glow = outline(0.84).map((q) => new THREE.Vector3(q.x, 0.06, -q.y));
    batch.add(lib.emissive(VELVET.rose, 2.1), new THREE.TubeGeometry(new THREE.CatmullRomCurve3(glow, false, 'catmullrom', 0.1), 70, 0.016, 6), 0, 0, 0, { cast: false });
    // Cushions, table, drinks and a low lamp
    for (const [x, z, r, c] of [[-1.5, 0.55, 0.6, 0xffb9d1], [-1.55, -0.5, -0.5, 0xd8a83a], [1.5, 0.92, 0.1, 0xffb9d1], [0.9, -0.94, -0.2, 0x3a1028]] as const) {
      batch.add(velvet(lib, c), new RoundedBoxGeometry(0.36, 0.34, 0.13, 4, 0.06), x, 0.63, z, { ry: Math.abs(z) > 0.8 ? (z > 0 ? Math.PI : 0) + r : Math.PI / 2 + r, rx: -0.25 });
    }
    batch.cyl(gold, 0.35, 0.03, 0, 0.26, 0.3, 0.05, 30);
    batch.cyl(gold, 0.35, 0.32, 0, 0.035, 0.035, 0.56, 16);
    batch.cyl(lib.surface('marble', 0x2c1a26, 0.12), 0.35, 0.62, 0, 0.5, 0.5, 0.04, 44);
    batch.add(gold, new THREE.TorusGeometry(0.5, 0.014, 8, 48), 0.35, 0.62, 0, { rx: Math.PI / 2 });
    batch.cyl(gold, 0.35, 0.66, 0, 0.05, 0.06, 0.04, 18);
    batch.cyl(lib.emissive(0xffb878, 1.5), 0.35, 0.78, 0, 0.055, 0.085, 0.16, 20, { cast: false });
    for (const [x, z, c] of [[0.1, 0.24, 0xff7aa8], [0.62, 0.2, 0xffc46a], [0.58, -0.26, 0x7ad8ff]] as const) {
      batch.cyl(lib.glass(0xf6eef2, 0.3, 1.2), x, 0.7, z, 0.036, 0.03, 0.12, 16, { cast: false });
      batch.cyl(lib.liquid(c, 0.9), x, 0.685, z, 0.032, 0.028, 0.08, 16, { cast: false });
    }
  });
}

/** Knee-high stage with a sequinned backdrop, microphone and a mirror ball. Local +Z faces the room. */
function buildNeonStage(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, p: InteriorPropSpec): void {
  const { x: w, y: h, z: d } = p.size;
  const gold = lib.gold();
  const rose = lib.neon(VELVET.rose, 3.2, 2.4);
  const violet = lib.neon(0x9a5aff, 3, 2.2);
  fixture(batch, parts, p.pos.x, p.pos.y - h / 2, p.pos.z, Math.PI, () => {
    batch.box(lib.lacquer(0x1b0a17), 0, h / 2, 0, w, h, d);
    batch.box(lib.surface('marble', 0x24101e, 0.08), 0, h + 0.012, 0, w - 0.16, 0.024, d - 0.16);
    for (const [y, mat] of [[h - 0.05, rose], [0.1, violet]] as const) {
      batch.box(mat, 0, y, d / 2 + 0.012, w, 0.04, 0.03, { cast: false });
      for (const s of [-1, 1]) batch.box(mat, s * (w / 2 + 0.012), y, 0, 0.03, 0.04, d, { cast: false });
    }
    // Chequer of light tiles under the performer
    for (let i = 0; i < 8; i++) for (let k = 0; k < 4; k++) if ((i + k) % 2) batch.box(lib.emissive([VELVET.rose, 0x8a4dff, VELVET.amber][(i + k * 2) % 3], 0.55), -2.45 + i * 0.7, h + 0.026, -1.05 + k * 0.7, 0.62, 0.008, 0.62, { cast: false });
    const bz = -d / 2 + 0.16;
    for (let i = 0; i < 27; i++) batch.cyl(velvet(lib, i % 2 ? 0x6b1534 : 0x7d1a40), -w / 2 + 0.12 + i * (w - 0.24) / 26, h + 1.75, bz + (i % 2) * 0.05, 0.13, 0.16, 3.5, 10);
    batch.box(gold, 0, h + 3.52, bz + 0.06, w + 0.1, 0.1, 0.26);
    neonTube(batch, rose, heartCurve(0.98, 0, h + 2.05), bz + 0.3, 0.04, true);
    neonTube(batch, violet, heartCurve(1.2, 0, h + 2.05), bz + 0.27, 0.026, true);
    // Microphone, monitors and speakers
    batch.cyl(gold, 0, h + 0.03, 0.45, 0.17, 0.19, 0.04, 26);
    batch.cyl(lib.chrome(0.2), 0, h + 0.72, 0.45, 0.014, 0.014, 1.4, 12);
    parts.sphere(0x2b2d33, 0, h + 1.47, 0.47, 0.05, 1, 1.2, 1, 16);
    batch.cyl(lib.chrome(0.3), 0, h + 1.4, 0.47, 0.03, 0.018, 0.1, 14);
    for (const s of [-1, 1]) {
      parts.box(0x131116, s * (w / 2 - 0.42), h + 0.75, -0.55, 0.56, 1.5, 0.5);
      for (const [y, r] of [[0.4, 0.2], [0.95, 0.15], [1.28, 0.07]]) {
        parts.cyl(0x2a262d, s * (w / 2 - 0.42), h + y, -0.29, r, r, 0.02, 28, { rx: Math.PI / 2 });
        parts.cyl(0x0c0a0e, s * (w / 2 - 0.42), h + y, -0.277, r * 0.55, r * 0.55, 0.02, 24, { rx: Math.PI / 2 });
      }
      batch.box(rose, s * (w / 2 - 0.42), h + 1.53, -0.55, 0.58, 0.03, 0.52, { cast: false });
    }
    // Mirror ball
    const facets = new THREE.IcosahedronGeometry(0.34, 3);
    facets.computeVertexNormals();
    batch.add(lib.chrome(0.06), facets, 0, h + 3.95, 0.5);
    parts.cyl(0x1a1519, 0, h + 4.6, 0.5, 0.012, 0.012, 0.9, 6);
  });
}

/** Everything between the layout's props: panelling, drapes, carpet, pendants and the ceiling coves' glow on the walls. */
function dressVelvetPalm(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, b: EnterableBuildingSpec): void {
  const { minX, maxX, minZ, maxZ } = b.bounds;
  const gold = lib.gold();
  const cx = (minX + maxX) / 2;
  // Plum carpet with a gold border from the door to the bar
  batch.ground(lib.overlay(velvet(lib, 0x4a1030), 3), cx - 7.4, cx + 7.4, 78.2, 86.4, WALK_Y + 0.02);
  for (const [x0, x1, z0, z1] of [[-7.2, 7.2, 78.4, 78.47], [-7.2, 7.2, 86.13, 86.2], [-7.2, -7.13, 78.4, 86.2], [7.13, 7.2, 78.4, 86.2]]) batch.ground(lib.overlay(lib.flat(0xc9983a, 0.4, 0.6), 4), cx + x0, cx + x1, z0, z1, WALK_Y + 0.024);
  const wallRun = (x: number, z: number, yaw: number, len: number, skip: (o: number) => boolean): void => fixture(batch, parts, x, 0, z, yaw, () => {
    const n = Math.max(2, Math.round(len / 1.9));
    const pitch = len / n;
    for (let i = 0; i < n; i++) {
      const o = (i - (n - 1) / 2) * pitch;
      if (skip(o)) continue;
      // Padded dado, gilt dado rail, damask panel above
      batch.add(velvet(lib, 0x54122f), new RoundedBoxGeometry(pitch - 0.06, 1.05, 0.1, 3, 0.045), o, 0.62, 0.05);
      batch.box(lib.lacquer(0x2b1020), o, 2.6, 0.02, pitch - 0.3, 2.5, 0.03);
      for (const s of [-1, 1]) {
        batch.box(gold, o, 2.6 + s * 1.26, 0.035, pitch - 0.28, 0.025, 0.025, { cast: false });
        batch.box(gold, o + s * (pitch / 2 - 0.15), 2.6, 0.035, 0.025, 2.54, 0.025, { cast: false });
      }
      if (i % 2 === 0) {
        // Shell sconce throwing a pool up the panel
        batch.cyl(gold, o, 2.1, 0.1, 0.03, 0.06, 0.16, 14);
        batch.add(lib.emissive(0xffa868, 2.2), new THREE.SphereGeometry(0.11, 18, 10, 0, TAU, 0, Math.PI / 2).rotateX(Math.PI), o, 2.3, 0.13, { cast: false });
        batch.add(lib.lightPool(0xff8a5a, 0.34), new THREE.PlaneGeometry(2.4, 2.6), o, 2.85, 0.07, { keepUv: true, cast: false, receive: false });
      }
    }
    batch.box(gold, 0, 1.2, 0.07, len, 0.045, 0.06, { cast: false });
    batch.box(lib.emissive(VELVET.rose, 1.9), 0, 5.02, 0.16, len, 0.04, 0.05, { cast: false });
    batch.box(lib.lacquer(0x1f0d19), 0, 4.94, 0.12, len, 0.1, 0.24, { cast: false });
  });
  wallRun(minX + 0.26, 85, Math.PI / 2, 17.4, () => false);
  wallRun(maxX - 0.26, 85, -Math.PI / 2, 17.4, () => false);
  wallRun(cx, maxZ - 0.26, Math.PI, 37.4, (o) => Math.abs(o) < 7.6 || (o < -8.6 && o > -15.3));
  // Rose drapes gathered beside every shop window
  for (const [x0, x1] of [[minX, -95.5], [-90.5, maxX]]) {
    const len = x1 - x0;
    batch.box(gold, (x0 + x1) / 2, 3.5, minZ + 0.42, len - 0.3, 0.05, 0.05);
    const n = Math.max(1, Math.floor((len - 1.4) / 4.4));
    for (let i = 0; i <= n; i++) {
      const c = x0 + (len / n) * i;
      for (let k = -3; k <= 3; k++) {
        const x = c + k * 0.12;
        if (x < x0 + 0.3 || x > x1 - 0.3) continue;
        batch.cyl(velvet(lib, k % 2 ? 0x8c1c48 : 0x731539), x, 1.78, minZ + 0.42 + (k % 2) * 0.05, 0.07, 0.085, 3.4, 9);
      }
    }
  }
  // Smoked-glass pendants over the bar and a tiered chandelier in the middle of the room
  for (let i = 0; i < 9; i++) {
    const x = cx - 7 + i * 1.75;
    parts.cyl(0x17100f, x, 4.45, 87.9, 0.008, 0.008, 1.9, 5);
    batch.cyl(gold, x, 3.5, 87.9, 0.03, 0.05, 0.08, 14);
    batch.add(lib.glass(0xffb08a, 0.34, 1), lathe([[0.05, 0.3], [0.14, 0.2], [0.16, 0.08], [0.11, 0]], 24), x, 3.18, 87.9, { cast: false });
    batch.add(lib.emissive(0xffc078, 3.4), new THREE.SphereGeometry(0.045, 12, 10), x, 3.34, 87.9, { cast: false });
  }
  for (const [r, y, n] of [[1.15, 4.2, 20], [0.75, 3.9, 14], [0.38, 3.65, 8]] as const) {
    batch.add(gold, new THREE.TorusGeometry(r, 0.022, 8, 56), cx, y, 81.6, { rx: Math.PI / 2 });
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      batch.add(lib.emissive(0xffd0a0, 2), new THREE.SphereGeometry(0.03, 8, 6), cx + Math.cos(a) * r, y + 0.07, 81.6 + Math.sin(a) * r, { cast: false });
      batch.add(lib.glass(0xfff0f4, 0.5, 1.4), new THREE.OctahedronGeometry(0.045).scale(0.8, 1.9, 0.8), cx + Math.cos(a) * r, y - 0.12, 81.6 + Math.sin(a) * r, { cast: false });
    }
  }
  parts.cyl(0xc9983a, cx, 4.75, 81.6, 0.02, 0.02, 1.3, 8);
  for (const [x, z] of [[minX + 1.2, 77.5], [maxX - 1.2, 77.5], [maxX - 1.2, 87.4]]) pottedPlant(parts, x, z, 1.15, 0xc9983a);
}

/** Dark ceiling sown with fibre-optic stars, rose and amber coves, and pin spots over the bar. */
function velvetCeiling(lib: MaterialLibrary, rb: GeometryBatch, b: EnterableBuildingSpec): void {
  const { minX, maxX, minZ, maxZ } = b.bounds;
  const h = b.height;
  const rnd = createRng(515);
  const plane = new THREE.PlaneGeometry(maxX - minX, maxZ - minZ);
  plane.rotateX(Math.PI / 2);
  rb.add(lib.material('velvet-ceiling', () => new THREE.MeshStandardMaterial({ color: 0x1c0d19, emissive: 0x4a1830, emissiveIntensity: 0.32, roughness: 0.9 })), plane, (minX + maxX) / 2, h + 0.01, (minZ + maxZ) / 2, { cast: false });
  const star = lib.emissive(0xffd8e4, 2.4);
  for (let i = 0; i < 190; i++) rb.add(star, new THREE.CircleGeometry(0.012 + rnd() * 0.018, 6).rotateX(Math.PI / 2), minX + 0.6 + rnd() * (maxX - minX - 1.2), h - 0.005, minZ + 0.6 + rnd() * (maxZ - minZ - 1.2), { cast: false });
  // Floating tray over the floor with light spilling round its edge
  const cx = (minX + maxX) / 2;
  rb.box(lib.lacquer(0x241020), cx, h - 0.18, 82, 12, 0.1, 5.4, { cast: false });
  for (const s of [-1, 1]) {
    rb.box(lib.emissive(VELVET.amber, 2), cx, h - 0.1, 82 + s * 2.55, 11.7, 0.04, 0.05, { cast: false });
    rb.box(lib.emissive(VELVET.rose, 2), cx + s * 5.85, h - 0.1, 82, 0.05, 0.04, 5.1, { cast: false });
  }
  for (let i = 0; i < 8; i++) for (const z of [89.9, 91.9]) {
    rb.cyl(lib.gold(), cx - 7 + i * 2, h - 0.02, z, 0.11, 0.11, 0.05, 20, { cast: false });
    rb.cyl(lib.emissive(0xffd2a0, 2.8), cx - 7 + i * 2, h - 0.05, z, 0.075, 0.075, 0.02, 18, { cast: false });
  }
}

/* ------------------------------------------------------------------ */
/* Wanted bulletin boards                                              */
/* ------------------------------------------------------------------ */

const BOARD_PX = { w: 1024, h: 760 } as const;
const BOARD_FACE = { w: 2.02, h: 1.5, y: 1.42 } as const;

/** Pen sketch of a face, filling a box `s` wide whose top-left corner is the origin. `kind` 0 is the protagonist. */
function mugshot(ctx: CanvasRenderingContext2D, s: number, h: number, kind: number): void {
  const tone = ['#b98a62', '#a8764e', '#dcb08a', '#7c5236'][kind];
  const hair = ['#201612', '#2b211c', '#5b2f22', '#171312'][kind];
  const shirt = ['#23242a', '#5b4a38', '#3c4f63', '#4a2a2a'][kind];
  const cx = s / 2;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, s, h);
  ctx.clip();
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#c9c4b6');
  g.addColorStop(1, '#a49e90');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, h);
  ctx.strokeStyle = 'rgba(40,36,30,.35)';
  ctx.lineWidth = Math.max(1, s * 0.006);
  for (let i = 1; i < 7; i++) {
    ctx.beginPath();
    ctx.moveTo(0, (h * i) / 7);
    ctx.lineTo(s, (h * i) / 7);
    ctx.stroke();
  }
  ctx.fillStyle = shirt;
  ctx.beginPath();
  ctx.ellipse(cx, h * 1.1, s * 0.46, h * 0.36, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = tone;
  // Bare shoulders either side of the protagonist's vest
  if (kind === 0) for (const k of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(cx + k * s * 0.36, h * 0.98, s * 0.15, h * 0.2, k * 0.35, 0, TAU);
    ctx.fill();
  }
  ctx.fillRect(cx - s * 0.1, h * 0.58, s * 0.2, h * 0.24);
  if (kind === 2) {
    ctx.fillStyle = hair;
    ctx.beginPath();
    ctx.ellipse(cx, h * 0.48, s * 0.27, h * 0.37, 0, 0, TAU);
    ctx.fill();
  }
  ctx.fillStyle = tone;
  ctx.beginPath();
  ctx.ellipse(cx, h * 0.44, s * 0.19, h * 0.25, 0, 0, TAU);
  ctx.fill();
  for (const k of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(cx + k * s * 0.19, h * 0.46, s * 0.03, h * 0.05, 0, 0, TAU);
    ctx.fill();
  }
  ctx.fillStyle = hair;
  ctx.beginPath();
  ctx.ellipse(cx, h * 0.27, s * 0.2, h * 0.12, 0, Math.PI, TAU);
  ctx.ellipse(cx, h * 0.285, s * 0.2, h * (kind === 2 ? 0.07 : 0.03), 0, 0, Math.PI);
  ctx.fill();
  if (kind === 0 || kind === 3) {
    // Stubble
    ctx.globalAlpha = kind ? 0.9 : 0.42;
    ctx.beginPath();
    ctx.ellipse(cx, h * 0.55, s * 0.17, h * 0.145, 0, 0, Math.PI);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = '#16110f';
  for (const k of [-1, 1]) {
    ctx.fillRect(cx + k * s * 0.08 - s * 0.028, h * 0.425, s * 0.056, h * 0.018);
    ctx.fillRect(cx + k * s * 0.08 - s * 0.045, h * (kind ? 0.385 : 0.392), s * 0.09, h * (kind ? 0.013 : 0.02));
  }
  ctx.fillStyle = 'rgba(70,28,22,.8)';
  ctx.fillRect(cx - s * 0.055, h * 0.585, s * 0.11, h * 0.014);
  ctx.fillStyle = 'rgba(60,40,28,.35)';
  ctx.fillRect(cx - s * 0.012, h * 0.47, s * 0.024, h * 0.06);
  if (kind === 0) {
    ctx.strokeStyle = '#c9a04a';
    ctx.lineWidth = s * 0.018;
    ctx.beginPath();
    ctx.arc(cx, h * 0.7, s * 0.14, 0.25, Math.PI - 0.25);
    ctx.stroke();
    // Aviators hooked over the vest's neckline
    ctx.lineWidth = s * 0.01;
    for (const k of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(cx + k * s * 0.05, h * 0.92, s * 0.045, h * 0.03, 0, 0, TAU);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** Paper pinned to the cork: tilted sheet with a soft shadow, drawn in its own local frame. */
function pinned(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, tilt: number, paper: string, draw: () => void, pin = '#c8281e'): void {
  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate(tilt);
  ctx.translate(-w / 2, -h / 2);
  ctx.shadowColor = 'rgba(20,10,4,.55)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, w, h);
  ctx.shadowColor = 'transparent';
  // Sun and rain
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, 'rgba(120,80,30,.06)');
  g.addColorStop(0.6, 'rgba(120,80,30,0)');
  g.addColorStop(1, 'rgba(110,70,24,.28)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  draw();
  ctx.fillStyle = 'rgba(0,0,0,.35)';
  ctx.beginPath();
  ctx.arc(w / 2 + 2, 12, 7, 0, TAU);
  ctx.fill();
  ctx.fillStyle = pin;
  ctx.beginPath();
  ctx.arc(w / 2, 9, 7, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.6)';
  ctx.beginPath();
  ctx.arc(w / 2 - 2, 7, 2.2, 0, TAU);
  ctx.fill();
  ctx.restore();
}

const MINCHO = '"Hiragino Mincho ProN", "Yu Mincho", serif';
const GOTHIC = '"Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif';
const FUGITIVES = [
  { name: 'ビクター・リオス', bounty: '$48,000', face: 1 },
  { name: 'エレナ・クルーズ', bounty: '$32,000', face: 2 },
  { name: 'マーカス・リード', bounty: '$75,000', face: 3 }
] as const;

function drawWantedBoard(ctx: CanvasRenderingContext2D, seed: number, listed: boolean): void {
  const { w, h } = BOARD_PX;
  const rnd = createRng(seed);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#a97a48';
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 5200; i++) {
    ctx.fillStyle = ['rgba(70,40,16,.35)', 'rgba(230,186,128,.4)', 'rgba(120,78,38,.4)'][i % 3];
    const r = 1 + rnd() * 3.4;
    ctx.fillRect(rnd() * w, rnd() * h, r, r * (0.6 + rnd()));
  }
  // Old pin holes and a torn corner somebody left behind
  ctx.fillStyle = 'rgba(40,20,6,.6)';
  for (let i = 0; i < 60; i++) ctx.fillRect(rnd() * w, rnd() * h, 2.4, 2.4);

  const poster = (x: number, y: number, pw: number, ph: number, tilt: number, f: (typeof FUGITIVES)[number]): void => pinned(ctx, x, y, pw, ph, tilt, '#eadcb8', () => {
    ctx.fillStyle = '#7a1a14';
    ctx.font = `900 ${pw * 0.2}px "Arial Black", Impact, sans-serif`;
    ctx.fillText('WANTED', pw / 2, ph * 0.155);
    ctx.save();
    ctx.translate(pw * 0.17, ph * 0.2);
    mugshot(ctx, pw * 0.66, ph * 0.46, f.face);
    ctx.restore();
    ctx.fillStyle = '#2a1c12';
    ctx.font = `700 ${pw * 0.1}px ${GOTHIC}`;
    ctx.fillText(f.name, pw / 2, ph * 0.765);
    ctx.fillStyle = '#7a1a14';
    ctx.font = `900 ${pw * 0.155}px "Arial Black", Impact, sans-serif`;
    ctx.fillText(f.bounty, pw / 2, ph * 0.905);
  });
  const notice = (x: number, y: number, pw: number, ph: number, tilt: number, paper: string, title: string, ink: string, lines: number, pin?: string): void => pinned(ctx, x, y, pw, ph, tilt, paper, () => {
    ctx.fillStyle = ink;
    ctx.font = `800 ${pw * 0.115}px ${GOTHIC}`;
    ctx.fillText(title, pw / 2, ph * 0.27, pw * 0.88);
    ctx.fillStyle = 'rgba(40,34,28,.6)';
    for (let i = 0; i < lines; i++) ctx.fillRect(pw * 0.12, ph * 0.38 + i * ph * (0.5 / lines), pw * (0.76 - (i === lines - 1 ? 0.3 : rnd() * 0.08)), Math.max(2, ph * 0.02));
  }, pin);

  // The middle column is where a fresh poster would go; without one it holds tide tables and a lost cat
  poster(36, 44, 232, 322, -0.035, FUGITIVES[0]);
  poster(54, 404, 222, 310, 0.03, FUGITIVES[1]);
  poster(762, 52, 228, 318, 0.028, FUGITIVES[2]);
  notice(770, 420, 218, 142, -0.045, '#dfe9f2', '防犯パトロール', '#1d3f7a', 4, '#2b6fd0');
  notice(790, 590, 186, 130, 0.05, '#f6e7a2', '夏祭り 参加者募集', '#9a3c12', 3, '#e0a020');
  if (!listed) {
    notice(322, 60, 380, 250, 0.012, '#f2efe4', '迷い猫をさがしています', '#3a2a1a', 6, '#3a9a5a');
    notice(330, 356, 176, 220, -0.03, '#f3d9dc', 'ヨガ教室', '#9c2c5a', 6, '#e0a020');
    notice(530, 372, 190, 180, 0.04, '#e4efdc', 'フリーマーケット', '#2f6a3a', 5, '#2b6fd0');
    notice(372, 600, 300, 118, -0.012, '#ece4d2', 'パームベイ市役所からのお知らせ', '#3a3428', 3);
    return;
  }
  // Underneath, edges of the older notices still show
  notice(306, 78, 200, 200, -0.09, '#f2efe4', '', '#3a2a1a', 6, '#3a9a5a');
  notice(548, 540, 200, 170, 0.1, '#e4efdc', '', '#2f6a3a', 5, '#2b6fd0');
  pinned(ctx, 312, 34, 404, 688, -0.008, '#f4e7c4', () => {
    const pw = 404;
    ctx.strokeStyle = '#8e1710';
    ctx.lineWidth = 7;
    ctx.strokeRect(13, 13, pw - 26, 662);
    ctx.fillStyle = '#9c160e';
    ctx.font = '900 80px "Arial Black", Impact, sans-serif';
    ctx.fillText('WANTED', pw / 2, 100, pw - 46);
    ctx.font = `900 58px ${MINCHO}`;
    ctx.fillText('指名手配', pw / 2, 166);
    ctx.save();
    ctx.translate(72, 186);
    mugshot(ctx, 260, 296, 0);
    ctx.strokeStyle = '#2a1c12';
    ctx.lineWidth = 5;
    ctx.strokeRect(0, 0, 260, 296);
    ctx.fillStyle = '#17120e';
    ctx.fillRect(52, 252, 156, 34);
    ctx.fillStyle = '#f4efe2';
    ctx.font = '700 22px "Courier New", monospace';
    ctx.fillText('PBPD 0417', 130, 276);
    ctx.restore();
    ctx.fillStyle = '#2a1c12';
    ctx.font = `800 31px ${GOTHIC}`;
    ctx.fillText('連続強盗・逃走犯', pw / 2, 528);
    ctx.fillStyle = '#9c160e';
    ctx.font = `900 42px ${GOTHIC}`;
    ctx.fillText('懸賞金 支払', pw / 2, 584);
    ctx.fillStyle = '#2a1c12';
    ctx.font = `600 21px ${GOTHIC}`;
    ctx.fillText('見かけた方は最寄りの警察署まで', pw / 2, 622);
    ctx.font = '700 19px "Courier New", monospace';
    ctx.fillText('PALM BAY POLICE DEPT.', pw / 2, 650);
  });
  // Strips of tape over the corners
  for (const [x, y, a] of [[318, 44, -0.75], [712, 46, 0.75], [316, 712, 0.72], [712, 710, -0.72]]) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.fillStyle = 'rgba(244,236,206,.72)';
    ctx.fillRect(-46, -14, 92, 28);
    ctx.fillStyle = 'rgba(255,255,255,.25)';
    ctx.fillRect(-46, -14, 92, 7);
    ctx.restore();
  }
}

/** Framed cork noticeboard under a shingled awning. Its sheet is repainted in place, without a word, when the poster goes up or comes down. */
class WantedBoard {
  readonly group = new THREE.Group();
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;
  private readonly material: THREE.MeshStandardMaterial;
  private listed = false;

  constructor(lib: MaterialLibrary, p: ExteriorPropSpec, private readonly seed: number) {
    this.group.name = p.id;
    // Faces whoever stands at the matching viewing spot
    const viewer = CITY_LAYOUT.heistNodes.filter((n) => n.type === 'wanted_board').sort((a, b) => Math.hypot(a.pos.x - p.pos.x, a.pos.z - p.pos.z) - Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z))[0];
    this.group.position.set(p.pos.x, visualGroundY(p.pos.x, p.pos.z), p.pos.z);
    this.group.rotation.y = viewer ? Math.round(Math.atan2(viewer.pos.x - p.pos.x, viewer.pos.z - p.pos.z) / (Math.PI / 2)) * (Math.PI / 2) : p.yaw ?? 0;

    const canvas = document.createElement('canvas');
    canvas.width = BOARD_PX.w;
    canvas.height = BOARD_PX.h;
    this.ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
    drawWantedBoard(this.ctx, seed, false);
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
    this.material = new THREE.MeshStandardMaterial({ map: this.texture, emissiveMap: this.texture, emissive: 0xffffff, roughness: 0.94 });
    lib.nightGlow(this.material, 0.06, 0.34);

    const batch = new GeometryBatch();
    const parts = new PartBuilder();
    const oak = lib.surface('wood', 0x6b4428, 0.8);
    const iron = lib.flat(0x23272c, 0.5, 0.6);
    const { w, h, y } = BOARD_FACE;
    const hw = w / 2 + 0.07;
    for (const s of [-1, 1]) {
      batch.box(oak, s * hw, 1.26, 0, 0.13, 2.52, 0.13);
      batch.box(iron, s * hw, 0.09, 0, 0.19, 0.18, 0.19);
      batch.box(oak, s * hw, 2.5, 0.16, 0.09, 0.09, 0.62);
      batch.box(oak, s * hw, 2.27, 0.2, 0.07, 0.07, 0.5, { rx: 0.85 });
      for (const k of [-0.55, 0.55]) batch.cyl(iron, s * hw, y + k, 0.075, 0.022, 0.022, 0.03, 10, { rx: Math.PI / 2 });
    }
    // Plank back, frame rails, cork set a finger's width behind them
    for (let i = 0; i < 6; i++) batch.box(lib.surface('wood', i % 2 ? 0x7c5233 : 0x704a2d, 0.9), 0, y - h / 2 + (i + 0.5) * (h / 6), -0.045, w, h / 6 - 0.012, 0.04);
    for (const s of [-1, 1]) batch.box(oak, 0, y + s * (h / 2 + 0.045), 0.02, w + 0.02, 0.1, 0.14);
    // Header plate
    const plate: SignStyle = { width: 1.5, height: 0.2, background: '#14316f', color: '#ffffff', border: '#dfe8ff', emissive: 0.35 };
    batch.box(iron, 0, 2.34, 0.05, 1.58, 0.25, 0.05);
    batch.add(lib.sign('掲示板 BULLETIN', plate), new THREE.PlaneGeometry(1.5, 0.2), 0, 2.34, 0.078, { keepUv: true, cast: false });
    // Little shingled awning pitched to shed the rain behind, lamp tucked under its lip
    for (let r = 0; r < 4; r++) for (let i = 0; i < 9; i++) parts.box([0x8a3b2a, 0x9c4733, 0x7c3325][(i * 2 + r) % 3], -1.16 + i * 0.29, 2.63 - r * 0.028 + 0.055, 0.42 - r * 0.2, 0.275, 0.03, 0.25, { rx: -0.16 });
    batch.box(oak, 0, 2.6, 0.12, 2.6, 0.04, 0.84, { rx: -0.14 });
    batch.box(oak, 0, 2.62, 0.53, 2.64, 0.1, 0.05);
    batch.cyl(iron, 0, 2.53, 0.46, 0.03, 0.03, 1.5, 12, { rz: Math.PI / 2 });
    batch.box(lib.neon(0xffdca0, 2.8, 0.7), 0, 2.505, 0.455, 1.4, 0.02, 0.04, { cast: false });
    const pool = new THREE.PlaneGeometry(3.4, 2.2);
    pool.rotateX(-Math.PI / 2);
    batch.add(lib.streetPool(0xffc080, 0.3), pool, 0, 0.03, 1.0, { keepUv: true, cast: false, receive: false });
    batch.build(this.group);
    parts.buildInto(this.group, lib.painted(0.85, 0.02));
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), this.material);
    face.position.set(0, y, 0.002);
    face.receiveShadow = true;
    this.group.add(face);
  }

  update(listed: boolean): void {
    if (listed === this.listed) return;
    this.listed = listed;
    drawWantedBoard(this.ctx, this.seed, listed);
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
    this.material.dispose();
  }
}

/* ------------------------------------------------------------------ */
/* Safehouse garage: two bays added east of the house                  */
/* ------------------------------------------------------------------ */

type GarageTier = PlayerState['garageTier'];

const EXT = { x1: 14, x2: 22.5, x3: 31.5, z0: -10, z1: 4 } as const;
const dynamicWalls = (...ids: string[]): WallSegment[] =>
  HOME_LAYOUT.enterableBuildings.flatMap((b) => b.walls.filter((w) => w.dynamicId !== undefined && ids.includes(w.dynamicId)));

interface GarageStage {
  group: THREE.Group;
  roof: THREE.Group;
  spec: EnterableBuildingSpec;
}

/** Lights, paint and polish that come with each garage level. Every stage shows or hides as a unit. */
class GarageWing {
  readonly group = new THREE.Group();
  readonly stages: [GarageStage, GarageStage];
  /** Outer wall of the first bay: gone once the showroom opens beyond it. */
  private readonly divider = new THREE.Group();

  constructor(lib: MaterialLibrary, home: EnterableBuildingSpec) {
    this.group.name = 'garage-wing';
    this.stages = [this.bay(lib, home), this.showroom(lib, home)];
    for (const s of this.stages) this.group.add(s.group);
    this.show(0);
  }

  show(tier: GarageTier): void {
    this.stages[0].group.visible = tier >= 1;
    this.stages[1].group.visible = tier >= 2;
    this.divider.visible = tier < 2;
  }

  private stage(lib: MaterialLibrary, home: EnterableBuildingSpec, name: string, x0: number, x1: number, batch: GeometryBatch, parts: PartBuilder, rb: GeometryBatch, walls: readonly WallSegment[]): GarageStage {
    const group = new THREE.Group();
    group.name = name;
    const roof = new THREE.Group();
    rb.build(roof);
    batch.build(group);
    if (!parts.isEmpty) parts.buildInto(group, lib.painted(0.6, 0.15));
    const shade = new ContactShade();
    shadeWalls(shade, walls);
    shade.build(group, lib);
    group.add(roof);
    return { group, roof, spec: { ...home, bounds: { minX: x0, maxX: x1, minZ: EXT.z0, maxZ: EXT.z1 } } };
  }

  /** Outlined parking bay with its number, nose towards the yard. */
  private marks(lib: MaterialLibrary, batch: GeometryBatch, x: number, label: string, color: number, y: number): void {
    const paint = lib.overlay(lib.flat(color, 0.75), 4);
    const half = 1.62;
    for (const s of [-1, 1]) batch.ground(paint, x + s * half - 0.06, x + s * half + 0.06, -5.9, 3.3, y);
    batch.ground(paint, x - half, x + half, -5.96, -5.84, y);
    for (let i = 0; i < 3; i++) batch.ground(paint, x - 0.5, x + 0.5, 2.1 + i * 0.36, 2.28 + i * 0.36, y);
    const stencil = lib.canvas(`bay:${label}:${color}`, 128, 128, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = `#${color.toString(16).padStart(6, '0')}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '900 92px "Arial Black", Impact, sans-serif';
      ctx.fillText(label, w / 2, h / 2 + 4);
    });
    stencil.transparent = true;
    stencil.depthWrite = false;
    stencil.polygonOffset = true;
    stencil.polygonOffsetFactor = -6;
    stencil.polygonOffsetUnits = -18;
    const geo = new THREE.PlaneGeometry(1.1, 1.1);
    geo.rotateX(-Math.PI / 2);
    batch.add(stencil, geo, x, y + 0.004, -7.0, { keepUv: true, cast: false });
  }

  /** Lv.1: poured-concrete double bay under a flat steel roof. */
  private bay(lib: MaterialLibrary, home: EnterableBuildingSpec): GarageStage {
    const batch = new GeometryBatch();
    const parts = new PartBuilder();
    const rb = new GeometryBatch();
    const G = WALK_Y + 0.012;
    const { x1, x2, z0, z1 } = EXT;
    const cx = (x1 + x2) / 2;
    const cz = (z0 + z1) / 2;
    const skin: Skin = { wall: lib.surface('concrete', 0xd6d1c7, 0.9), frame: lib.flat(0x2b3138, 0.5, 0.4), accent: lib.flat(0xf2b62c, 0.7) };
    const steel = lib.flat(0x2b3138, 0.45, 0.55);
    const walls = dynamicWalls('garage_ext1_north', 'garage_ext1_east');
    for (const w of walls.filter((w) => w.dynamicId === 'garage_ext1_north')) buildWall(lib, batch, home, w, skin);
    batch.ground(lib.overlay(lib.surface('concrete', 0xb4b1ab, 0.72), 3), x1 - 0.25, x2, z0, z1, G + 0.006);
    // Apron joining both bays to the drive
    batch.ground(lib.overlay(lib.surface('concrete', 0xcdc3b3, 0.95)), 12, x2 + 0.2, z1, 11.6, WALK_Y - 0.006);
    for (const x of [14, 18.4]) batch.ground(lib.overlay(lib.flat(0x8f877b, 1), 2), x - 0.02, x + 0.02, z1, 11.6, WALK_Y);
    HOME_LAYOUT.garageBays.filter((b) => b.minTier === 1).forEach((b, i) => this.marks(lib, batch, b.pos.x, String(i + 2), 0xf2b62c, G + 0.012));
    // Header where the old house wall stood, and the beam across the open front
    batch.box(steel, x1, home.height - 0.22, cz, 0.56, 0.44, z1 - z0 + 0.5);
    for (const z of [z0 + 0.3, z1]) batch.box(steel, x1, home.height / 2, z, 0.56, home.height, 0.5);
    batch.box(steel, cx, 3.98, z1, x2 - x1, 0.52, 0.42);
    batch.box(lib.emissive(0xfff0d2, 2), cx, 3.7, z1 - 0.1, x2 - x1 - 0.8, 0.04, 0.08, { cast: false });
    // Rolled shutter housing and guide rails
    batch.cyl(lib.surface('metal', 0xc9ced3, 0.5, 0.5), cx, 3.62, z1 - 0.42, 0.24, 0.24, x2 - x1 - 0.9, 22, { rz: Math.PI / 2 });
    for (const x of [x1 + 0.4, x2 - 0.02]) batch.box(steel, x, 1.9, z1, 0.16, 3.8, 0.34);
    wallSign(lib, batch, 'GARAGE', { width: 2.6, height: 0.36, background: '#20262d', color: '#ffd25a', border: '#f2b62c', emissive: 0.7 }, cx, 3.99, z1 + 0.216, 0);
    // North wall: slatted tool wall, drawers, tyre rack, compressor
    fixture(batch, parts, cx, G, z0 + 0.25, 0, () => {
      for (let i = 0; i < 9; i++) parts.box(i % 2 ? 0x3a434c : 0x434d57, 0, 1.25 + i * 0.17, 0.03, 7.4, 0.155, 0.04);
      const tools: Array<[number, number, number, number]> = [[-3.3, 0.5, 0.05, 0xc6d0d7], [-3.0, 0.62, 0.05, 0xc6d0d7], [-2.7, 0.44, 0.06, 0xe0762c], [-2.4, 0.56, 0.05, 0xc6d0d7], [-2.05, 0.36, 0.14, 0x2f6f86], [-1.65, 0.5, 0.05, 0xe0762c]];
      for (const [x, l, w, c] of tools) parts.box(c, x, 2.1, 0.08, w, l, 0.035);
      parts.box(0xc4302b, -2.3, 0.45, 0.34, 2.4, 0.86, 0.6);
      for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) {
        parts.box(0xdb4239, -3.08 + k * 0.78, 0.2 + r * 0.26, 0.65, 0.73, 0.22, 0.02);
        parts.box(0xe8ecef, -3.08 + k * 0.78, 0.27 + r * 0.26, 0.67, 0.5, 0.02, 0.02);
      }
      parts.box(0x23282e, -2.3, 0.9, 0.34, 2.5, 0.05, 0.66);
      // Wheels on pegs
      for (let i = 0; i < 4; i++) {
        const x = 0.35 + i * 0.95;
        parts.add(new THREE.TorusGeometry(0.28, 0.1, 12, 30), 0x17191c, x, 2.05, 0.16);
        parts.cyl(0xc2c9d0, x, 2.05, 0.16, 0.2, 0.2, 0.1, 24, { rx: Math.PI / 2 });
        for (let k = 0; k < 5; k++) parts.box(0x2b3138, x + Math.cos(k * 1.257) * 0.1, 2.05 + Math.sin(k * 1.257) * 0.1, 0.215, 0.14, 0.035, 0.01, { rz: k * 1.257 });
      }
      parts.capsule(0x2f6fae, 2.9, 0.36, 0.45, 0.24, 0.62, { rz: Math.PI / 2 });
      parts.box(0x23282e, 2.9, 0.68, 0.45, 0.42, 0.22, 0.3);
      for (const s of [-1, 1]) parts.cyl(0x17191c, 2.9 + s * 0.36, 0.11, 0.45, 0.1, 0.1, 0.08, 16, { rx: Math.PI / 2 });
      for (let i = 0; i < 3; i++) parts.cyl([0xc4302b, 0x3b82c4, 0xf2b62c][i], 1.3 + i * 0.42, 0.2, 0.4, 0.14, 0.14, 0.38, 18);
      batch.box(lib.emissive(0xffe2ae, 2.2), 0, 2.82, 0.08, 7.4, 0.04, 0.05, { cast: false });
    });
    // The bench's tool board loses the wall behind it: give it legs and a back
    parts.box(0x2b3138, 13.68, 1.0, -8.2, 0.06, 2.0, 0.07);
    parts.box(0x2b3138, 13.68, 1.0, -4.8, 0.06, 2.0, 0.07);
    parts.box(0x384149, 13.66, 1.95, -6.5, 0.05, 1.56, 3.66);

    // East side while this is the last bay
    const db = new GeometryBatch();
    for (const w of walls.filter((w) => w.dynamicId === 'garage_ext1_east')) buildWall(lib, db, home, w, skin);
    db.build(this.divider);
    const ds = new ContactShade();
    shadeWalls(ds, walls.filter((w) => w.dynamicId === 'garage_ext1_east'));
    ds.build(this.divider, lib);

    // Flat roof tucked just under the house eaves
    const top = home.height - 0.06;
    rb.box(lib.surface('metal', 0x8d959c, 0.7, 0.3), (x1 + x2) / 2 + 0.3, top - 0.1, cz, x2 - x1 + 0.1, 0.16, z1 - z0 + 0.5);
    rb.box(steel, cx + 0.3, top - 0.02, z1 + 0.26, x2 - x1 + 0.1, 0.34, 0.08);
    rb.box(steel, cx + 0.3, top - 0.02, z0 - 0.26, x2 - x1 + 0.1, 0.34, 0.08);
    for (let i = 0; i < 3; i++) for (let k = 0; k < 4; k++) {
      // Recessed panels: dark bezel, soft white diffuser
      const x = x1 + 1.6 + i * 2.65;
      const z = z0 + 2 + k * 3.3;
      rb.box(steel, x, top - 0.185, z, 0.94, 0.03, 0.94, { cast: false });
      rb.box(lib.emissive(0xfff2dc, 2.3), x, top - 0.205, z, 0.8, 0.02, 0.8, { cast: false });
    }
    for (let i = 0; i < 4; i++) rb.box(steel, cx, top - 0.24, z0 + 3.65 + i * 3.3 - 0.0, x2 - x1, 0.12, 0.1, { cast: false });
    const stage = this.stage(lib, home, 'garage-lv1', x1, x2, batch, parts, rb, walls.filter((w) => w.dynamicId === 'garage_ext1_north'));
    stage.group.add(this.divider);
    return stage;
  }

  /** Lv.2: glass-roofed showroom, polished floor, light running round every plinth. */
  private showroom(lib: MaterialLibrary, home: EnterableBuildingSpec): GarageStage {
    const batch = new GeometryBatch();
    const parts = new PartBuilder();
    const rb = new GeometryBatch();
    const G = WALK_Y + 0.012;
    const { x2, x3, z0, z1 } = EXT;
    const cx = (x2 + x3) / 2;
    const cz = (z0 + z1) / 2;
    const W = x3 - x2;
    const D = z1 - z0;
    const gold = lib.gold();
    const frame = lib.flat(0x1b2026, 0.35, 0.65);
    const marble = lib.surface('marble', 0xf3eee6, 0.18);
    const cool = lib.emissive(0xdff2ff, 2.6);
    const warm = lib.emissive(0xffc46a, 2.4);
    const glass = lib.glass(0xbfe6f2, 0.2, 1);
    const walls = dynamicWalls('garage_ext2_north', 'garage_ext2_east');
    // Curtain wall: marble kerb, dark mullions, clear panes
    for (const w of walls) {
      const f = wallFrame(w);
      const len = f.end - f.start;
      wallBox(batch, marble, f, f.start - 0.25, f.end + 0.25, 0, 0.5, w.thickness);
      wallBox(batch, gold, f, f.start, f.end, 0.5, 0.54, w.thickness + 0.04, 0, false);
      wallBox(batch, frame, f, f.start - 0.25, f.end + 0.25, w.height - 0.4, w.height, w.thickness);
      wallBox(batch, glass, f, f.start, f.end, 0.54, w.height - 0.4, 0.05, 0, false);
      const n = Math.round(len / 2.25);
      for (let i = 0; i <= n; i++) {
        const c = f.start + (len * i) / n;
        wallBox(batch, frame, f, c - 0.06, c + 0.06, 0.5, w.height - 0.4, 0.26);
      }
      wallBox(batch, frame, f, f.start, f.end, 2.6, 2.66, 0.14);
    }
    // Mirror-dark epoxy inside a marble margin, gold inlay between them
    batch.ground(lib.overlay(marble, 2), x2, x3, z0, z1, G + 0.004);
    batch.ground(lib.overlay(lib.surface('marble', 0x23272e, 0.07), 3), x2 + 0.55, x3 - 0.6, z0 + 0.7, z1 - 0.35, G + 0.008);
    const inlay = lib.overlay(lib.flat(0xd8a83a, 0.3, 0.8), 4);
    for (const [a, b, c, d] of [[x2 + 0.5, x3 - 0.55, z0 + 0.65, z0 + 0.7], [x2 + 0.5, x3 - 0.55, z1 - 0.35, z1 - 0.3], [x2 + 0.5, x2 + 0.55, z0 + 0.65, z1 - 0.3], [x3 - 0.6, x3 - 0.55, z0 + 0.65, z1 - 0.3]]) batch.ground(inlay, a, b, c, d, G + 0.012);
    batch.ground(lib.overlay(lib.surface('concrete', 0xcdc3b3, 0.95)), x2 + 0.2, x3, z1, 11.6, WALK_Y - 0.006);
    batch.ground(lib.overlay(marble, 2), x2, x3, z1 + 0.25, z1 + 1.5, WALK_Y + 0.006);
    HOME_LAYOUT.garageBays.filter((b) => b.minTier === 2).forEach((b, i) => {
      // Display pad: a ring of light flush with the floor round each car
      const pad = (r0: number, r1: number, mat: THREE.Material, y: number): void => {
        const geo = new THREE.RingGeometry(r0, r1, 72);
        geo.rotateX(-Math.PI / 2);
        geo.scale(0.62, 1, 1);
        batch.add(mat, geo, b.pos.x, G + y, b.pos.z, { cast: false });
      };
      pad(2.92, 3.0, lib.overlay(i ? warm : cool, 5), 0.016);
      pad(2.74, 2.78, lib.overlay(lib.flat(0xd8a83a, 0.3, 0.8), 5), 0.014);
      const spill = new THREE.PlaneGeometry(4.3, 7.2);
      spill.rotateX(-Math.PI / 2);
      batch.add(lib.lightPool(i ? 0xffb860 : 0xa8dcff, 0.3), spill, b.pos.x, G + 0.02, b.pos.z, { keepUv: true, cast: false, receive: false });
      this.marks(lib, batch, b.pos.x, String(i + 4), 0xd8a83a, G + 0.014);
      // Name rail and spot bar above
      batch.box(frame, b.pos.x, 4.0, b.pos.z - 1.2, 2.6, 0.06, 0.06, { cast: false });
      for (const o of [-1, -0.33, 0.33, 1]) {
        batch.cyl(frame, b.pos.x + o, 3.88, b.pos.z - 1.16, 0.055, 0.075, 0.2, 16, { rx: -0.35, cast: false });
        batch.cyl(lib.emissive(0xfff4e0, 4), b.pos.x + o, 3.79, b.pos.z - 1.125, 0.05, 0.05, 0.012, 16, { rx: -0.35, cast: false });
      }
    });
    // Light strips along the kerbs, up the corners and round the opening
    batch.box(cool, cx, 0.1, z0 + 0.3, W - 0.6, 0.035, 0.04, { cast: false });
    batch.box(cool, x3 - 0.3, 0.1, cz, 0.04, 0.035, D - 0.6, { cast: false });
    batch.box(warm, cx, 0.58, z0 + 0.24, W - 0.6, 0.025, 0.04, { cast: false });
    batch.box(warm, x3 - 0.24, 0.58, cz, 0.04, 0.025, D - 0.6, { cast: false });
    batch.box(frame, cx, 4.0, z1, W, 0.5, 0.36);
    batch.box(warm, cx, 3.73, z1, W - 0.5, 0.035, 0.1, { cast: false });
    for (const x of [x2, x3]) {
      batch.box(marble, x, 2.1, z1, 0.5, 4.2, 0.5);
      batch.box(warm, x + (x === x2 ? 0.27 : -0.27), 2.0, z1, 0.03, 3.3, 0.06, { cast: false });
    }
    wallSign(lib, batch, 'SHOWROOM', { width: 3.4, height: 0.38, background: '#171b21', color: '#ffe9b8', border: '#d8a83a', font: 'serif', glow: '#ffb84a', emissive: 1 }, cx, 4.0, z1 + 0.19, 0);
    // Trophy plinths and a leather bench at the back
    for (const [x, k] of [[x2 + 1.1, 0], [cx, 1], [x3 - 1.1, 2]] as const) {
      batch.box(marble, x, 0.5, z0 + 1.1, 0.5, 1.0, 0.5);
      batch.box(k === 1 ? warm : cool, x, 0.06, z0 + 1.1, 0.56, 0.04, 0.56, { cast: false });
      batch.cyl(gold, x, 1.04, z0 + 1.1, 0.12, 0.15, 0.08, 24);
      batch.add(gold, lathe([[0.02, 0], [0.03, 0.05], [0.02, 0.12], [0.1, 0.2], [0.14, 0.34], [0.15, 0.42]], 26), x, 1.08, z0 + 1.1);
      for (const s of [-1, 1]) batch.add(gold, new THREE.TorusGeometry(0.07, 0.014, 8, 20), x + s * 0.17, 1.36, z0 + 1.1);
    }

    // Glass roof: steel portal frames carrying five rows of skylights
    const top = home.height - 0.06;
    const bays = 5;
    rb.box(frame, x2 + 0.02, top - 0.12, cz, 0.36, 0.26, D + 0.5);
    rb.box(frame, x3, top - 0.05, cz, 0.56, 0.3, D + 0.5);
    for (let i = 0; i <= bays; i++) {
      const z = z0 + (D * i) / bays;
      rb.box(frame, cx, top - 0.08, z, W + 0.3, 0.2, i === 0 || i === bays ? 0.5 : 0.14);
      if (i > 0 && i < bays) rb.box(cool, cx, top - 0.195, z, W - 0.9, 0.025, 0.06, { cast: false });
    }
    for (const k of [1 / 3, 2 / 3]) rb.box(frame, x2 + W * k, top - 0.05, cz, 0.08, 0.12, D, { cast: false });
    rb.box(lib.glass(0xcdeefa, 0.16, 1.1), cx, top + 0.02, cz, W - 0.3, 0.04, D - 0.2, { cast: false });
    return this.stage(lib, home, 'garage-lv2', x2, x3, batch, parts, rb, walls);
  }
}

/* ------------------------------------------------------------------ */
/* Safehouse: three standards of living                                */
/* ------------------------------------------------------------------ */

type HouseTier = PlayerState['houseTier'];

interface HomeShell {
  group: THREE.Group;
  roof: THREE.Group;
  /** East wall and its trim: taken down once the garage grows past it. */
  east: THREE.Group;
}

/** Walls, floor, facade and roof of the house at one tier. Furniture is shared, so only the finish changes. */
function buildHomeShell(lib: MaterialLibrary, b: EnterableBuildingSpec, tier: HouseTier): HomeShell {
  const { minX, maxX, minZ, maxZ } = b.bounds;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const h = b.height;
  const rnd = createRng(90 + tier);
  const main = { batch: new GeometryBatch(), parts: new PartBuilder() };
  const side = { batch: new GeometryBatch(), parts: new PartBuilder() };
  let { batch, parts } = main;
  const gold = lib.gold();
  const skin: Skin = [
    { wall: lib.surface('wood', 0xb3a28c, 1), frame: lib.flat(0x6e5a48, 0.9), accent: lib.flat(0x5d4a3b, 0.95) },
    { wall: lib.surface('stucco', 0xf3ece0, 0.94), frame: lib.flat(0x2d3a42, 0.5, 0.25), accent: lib.surface('tile', 0x3f8f94, 0.5) },
    { wall: lib.surface('marble', 0xf4ecdf, 0.32), frame: gold, accent: lib.surface('marble', 0x3a3034, 0.25) }
  ][tier];
  const timber = [lib.surface('wood', 0x7d6a56, 0.95), lib.surface('wood', 0x7a5236, 0.85), gold][tier];

  const floor = [lib.surface('wood', 0x8a745c, 0.95), lib.surface('wood', b.floorColor, 0.75), lib.surface('marble', 0xf1e6d6, 0.2)][tier];
  batch.ground(lib.overlay(floor, 2), minX, maxX, minZ, maxZ, WALK_Y + 0.012);
  for (const w of b.walls) if (!w.dynamicId) buildWall(lib, batch, b, w, skin);
  const eastWalls = b.walls.filter((w) => w.dynamicId === 'garage_wall_tier0');
  for (const w of eastWalls) buildWall(lib, side.batch, b, w, skin);
  buildHomeFacade(lib, batch, parts, b, skin.wall, timber);

  // Local +Z points out of each outside wall
  const outside = (dir: Dir, fn: (length: number) => void): void => {
    const f = facade(b.bounds, dir);
    ({ batch, parts } = dir === 'E' ? side : main);
    fixture(batch, parts, f.x, 0, f.z, DIR_YAW[dir], () => fn(f.length));
    ({ batch, parts } = main);
  };

  const roof = new THREE.Group();
  roof.name = `roof:home:${tier}`;
  const rb = new GeometryBatch();
  const ceiling = new THREE.PlaneGeometry(maxX - minX, maxZ - minZ);
  ceiling.rotateX(Math.PI / 2);

  if (tier === 0) {
    // Mismatched boards nailed over the worst of it, tarps and a patched window
    for (const dir of ['N', 'E', 'W', 'S'] as Dir[]) outside(dir, (len) => {
      const n = Math.round(len / 2.1);
      for (let i = 0; i < n; i++) {
        const x = ((i + 0.3 + rnd() * 0.4) / n - 0.5) * (len - 1.4);
        const opening = dir === 'S' && ((x > -8.6 && x < -3.4) || (x > 3.2 && x < 12.8));
        if (opening) continue;
        const y = 0.6 + rnd() * 3;
        const tone = [0x6f5c49, 0x9b8365, 0x54463a, 0x8d7a66][Math.floor(rnd() * 4)];
        const tilt = (rnd() - 0.5) * 0.34;
        const bw = 1.1 + rnd() * 0.9;
        parts.box(tone, x, y, 0.29, bw, 0.2, 0.05, { rz: tilt });
        if (rnd() > 0.5) parts.box(tone, x + 0.1, y + 0.23, 0.28, bw * 0.9, 0.18, 0.05, { rz: tilt + 0.05 });
        for (const s of [-1, 1]) parts.sphere(0x2a2624, x + s * bw * 0.42, y + s * Math.sin(tilt) * bw * 0.42, 0.325, 0.022, 1, 1, 1, 6);
      }
      for (let y = 0.5; y < h; y += 0.42) parts.box(0x54483c, 0, y, 0.256, dir === 'S' ? 0.01 : len, 0.02, 0.02);
    });
    // Rusted corrugated roof laid in crooked sheets over a sagging deck
    const rust = [lib.surface('metal', 0xa0613c, 0.95, 0.15), lib.surface('metal', 0x7d4a33, 0.95, 0.15), lib.surface('metal', 0x8c8a84, 0.8, 0.3)];
    rb.box(lib.surface('wood', 0x6a5a4a, 0.95), cx, h + 0.1, cz, maxX - minX + 1.2, 0.2, maxZ - minZ + 1.2);
    for (let i = 0; i < 12; i++) for (let k = 0; k < 2; k++) {
      const sheet = new THREE.BoxGeometry(2.7, 0.06, 8.6);
      rb.add(rust[(i * 2 + k * 3 + Math.floor(rnd() * 2)) % 3], sheet, minX - 0.2 + i * 2.6, h + 0.3 + (i % 2) * 0.05 + k * 0.07, cz - 3.7 + k * 7.4, { ry: (rnd() - 0.5) * 0.05, rx: (k ? 1 : -1) * 0.02 });
    }
    for (let i = 0; i < 5; i++) rb.add(lib.flat(0x1f2022, 0.95), new THREE.TorusGeometry(0.34, 0.13, 8, 18), minX + 3 + i * 5.6, h + 0.5, cz - 3 + (i % 2) * 5, { rx: Math.PI / 2 });
    rb.add(lib.flat(0x2f6fae, 0.8), new THREE.BoxGeometry(4.6, 0.03, 3.4), -7, h + 0.46, cz + 2, { ry: 0.14 });
    rb.cyl(lib.flat(0x6a5e55, 0.8, 0.3), minX + 3.4, h + 1, minZ + 1.6, 0.15, 0.15, 1.6, 10);
    rb.add(lib.surface('wood', 0x83705c, 1), ceiling, cx, h - 0.012, cz, { cast: false });
    for (let i = 0; i < 9; i++) rb.box(timber, minX + 1.7 + i * 3.1, h - 0.13, cz, 0.24, 0.26, maxZ - minZ - 0.5, { cast: false });
    // One bare bulb on a flex does all the work
    parts.cyl(0x201c1a, -6.4, h - 0.55, -2.6, 0.012, 0.012, 1.1, 6);
    parts.cyl(0x2b2622, -6.4, h - 1.12, -2.6, 0.04, 0.05, 0.12, 10);
    batch.add(lib.emissive(0xffa850, 3.4), new THREE.SphereGeometry(0.085, 14, 10), -6.4, h - 1.24, -2.6, { cast: false });
    // Junk along the side of the house
    outside('W', () => {
      for (let i = 0; i < 5; i++) parts.box([0x8a6f52, 0x6d5a48, 0x3d4a52][i % 3], -5 + i * 1.7, 0.3 + (i % 2) * 0.1, 0.9, 0.8, 0.6 + (i % 2) * 0.2, 0.7, { ry: i * 0.3 });
    });
  } else if (tier === 1) {
    // Tiled dado and slim cornices on clean plaster
    for (const dir of ['N', 'E', 'W'] as Dir[]) outside(dir, (len) => {
      batch.box(lib.surface('tile', 0x3f8f94, 0.45), 0, 0.5, 0.27, len, 0.9, 0.06);
      batch.box(lib.flat(0xffffff, 0.6), 0, 0.98, 0.28, len, 0.07, 0.1);
    });
    const slab = lib.surface('stucco', 0xe8dfd0, 0.95);
    const w = maxX - minX + 1.8;
    const d = maxZ - minZ + 1.8;
    rb.box(slab, cx, h + 0.17, cz, w, 0.32, d);
    for (const s of [-1, 1]) {
      rb.box(slab, cx, h + 0.58, cz + s * (d / 2 - 0.14), w, 0.56, 0.28);
      rb.box(slab, cx + s * (w / 2 - 0.14), h + 0.58, cz, 0.28, 0.56, d - 0.5);
      rb.box(lib.surface('tile', 0xb5583a, 0.7), cx, h + 0.92, cz + s * (d / 2 - 0.14), w + 0.14, 0.12, 0.44);
      rb.box(lib.surface('tile', 0xb5583a, 0.7), cx + s * (w / 2 - 0.14), h + 0.92, cz, 0.44, 0.12, d - 0.6);
    }
    // Solar panels earn their keep
    for (let i = 0; i < 5; i++) {
      rb.box(lib.tintedWindow(0x14263f), minX + 5 + i * 2.5, h + 0.78, cz - 2.6, 2.2, 0.06, 2.6, { rx: 0.28 });
      rb.box(lib.flat(0xb9c2c8, 0.5, 0.5), minX + 5 + i * 2.5, h + 0.5, cz - 3.4, 2, 0.5, 0.06);
    }
    addRooftopKit(lib, rb, { minX: 2, maxX: 14, minZ, maxZ }, h + 0.33, rnd, 1);
    rb.add(ceilingMaterial(lib), ceiling, cx, h - 0.012, cz, { cast: false });
    for (let i = 0; i < 6; i++) for (let k = 0; k < 3; k++) {
      const x = minX + 1.6 + i * 2.6;
      rb.cyl(lib.flat(0xffffff, 0.5), x, h - 0.01, minZ + 2 + k * 5, 0.19, 0.19, 0.03, 20, { cast: false });
      rb.cyl(lib.emissive(0xffe3b8, 2.8), x, h - 0.03, minZ + 2 + k * 5, 0.13, 0.13, 0.02, 18, { cast: false });
    }
    batch.box(lib.neon(0x35e0d0, 2.4, 0.5), -6, 3.08, maxZ + 3.06, 7, 0.05, 0.05, { cast: false });
  } else {
    // Villa: pilasters, glass balustrade, coves inside and out
    const cove = lib.emissive(0xffa83a, 2.4);
    const outer = lib.neon(0xffa83a, 3, 0.6);
    for (const dir of ['N', 'E', 'W', 'S'] as Dir[]) outside(dir, (len) => {
      batch.box(outer, 0, h - 0.12, 0.4, len + 0.6, 0.06, 0.06, { cast: false });
      const n = Math.round(len / 4.6);
      for (let i = 0; i <= n; i++) {
        const x = (i / n - 0.5) * (len - 0.6);
        if (dir === 'S' && ((x > -8.4 && x < -3.6) || (x > 3.6 && x < 12.4))) continue;
        batch.box(lib.surface('marble', 0xffffff, 0.3), x, h / 2, 0.34, 0.5, h, 0.22);
        batch.box(gold, x, h - 0.5, 0.36, 0.62, 0.12, 0.3);
        batch.box(gold, x, 0.34, 0.36, 0.62, 0.12, 0.3);
        batch.box(outer, x, 0.08, 0.55, 0.4, 0.05, 0.08, { cast: false });
      }
    });
    const slab = lib.surface('marble', 0xefe5d4, 0.35);
    const w = maxX - minX + 2.4;
    const d = maxZ - minZ + 2.4;
    rb.box(slab, cx, h + 0.2, cz, w, 0.4, d);
    rb.box(gold, cx, h + 0.42, cz, w + 0.1, 0.06, d + 0.1);
    const rail = lib.glass(0xbfe8f0, 0.24, 1);
    for (const s of [-1, 1]) {
      rb.box(rail, cx, h + 0.9, cz + s * (d / 2 - 0.15), w - 0.3, 0.86, 0.05, { cast: false });
      rb.box(rail, cx + s * (w / 2 - 0.15), h + 0.9, cz, 0.05, 0.86, d - 0.3, { cast: false });
      rb.box(gold, cx, h + 1.36, cz + s * (d / 2 - 0.15), w - 0.2, 0.07, 0.1);
      rb.box(gold, cx + s * (w / 2 - 0.15), h + 1.36, cz, 0.1, 0.07, d - 0.2);
    }
    // Rooftop lounge under a slatted pergola
    const teak = lib.surface('wood', 0x8a5a38, 0.7);
    for (const x of [-11, -4]) for (const z of [-8, -2]) rb.box(teak, x, h + 1.7, z, 0.2, 2.6, 0.2);
    for (let i = 0; i < 12; i++) rb.box(teak, -11.4 + i * 0.71, h + 3.06, -5, 0.14, 0.12, 7);
    rb.box(outer, -7.5, h + 2.96, -8, 7, 0.05, 0.05, { cast: false });
    rb.box(lib.flat(0xf4efe4, 0.9), -7.5, h + 0.75, -6.8, 5, 0.6, 1.4);
    rb.box(lib.flat(0xf4efe4, 0.9), -7.5, h + 1.2, -7.4, 5, 0.6, 0.3);
    rb.add(lib.material('villa-ceiling', () => new THREE.MeshStandardMaterial({ color: 0xf2e8d8, emissive: 0xffdca8, emissiveIntensity: 0.3, roughness: 0.9 })), ceiling, cx, h - 0.012, cz, { cast: false });
    // Amber cove washes down from a dropped soffit in both rooms
    for (const [x0, x1] of [[minX + 0.25, 1.75], [2.25, maxX - 0.25]] as const) {
      const mx = (x0 + x1) / 2;
      for (const s of [-1, 1]) {
        rb.box(slab, mx, h - 0.16, cz + s * 6.35, x1 - x0, 0.3, 0.8, { cast: false });
        rb.box(cove, mx, h - 0.06, cz + s * 5.9, x1 - x0 - 1.4, 0.06, 0.06, { cast: false });
        rb.box(slab, s < 0 ? x0 + 0.4 : x1 - 0.4, h - 0.16, cz, 0.8, 0.3, 11.9, { cast: false });
        rb.box(cove, s < 0 ? x0 + 0.85 : x1 - 0.85, h - 0.06, cz, 0.06, 0.06, 11.6, { cast: false });
      }
      batch.box(cove, mx, WALK_Y + 0.1, minZ + 0.32, x1 - x0, 0.05, 0.04, { cast: false });
    }
    // Uplit palms-in-pots and a marble apron at the front
    batch.ground(lib.overlay(lib.surface('marble', 0xe6dac8, 0.3), 1), -14, 2.8, maxZ, 9.4, WALK_Y + 0.008);
    for (const x of [-10.4, -1.6]) pottedPlant(parts, x, maxZ + 2.6, 1.5, 0xd8a13a);
  }

  rb.build(roof);
  const group = new THREE.Group();
  group.name = `home-tier-${tier}`;
  batch.build(group);
  parts.buildInto(group, lib.painted(0.8, 0.02));
  const east = new THREE.Group();
  side.batch.build(east);
  if (!side.parts.isEmpty) side.parts.buildInto(east, lib.painted(0.8, 0.02));
  const shade = new ContactShade();
  shadeWalls(shade, eastWalls);
  shade.build(east, lib);
  group.add(roof, east);
  return { group, roof, east };
}

/** Height of the sentry's gun axis above its feet. */
const TURRET_AXIS = 1.12;

/** Upgrades bought for the safehouse: they appear where they were delivered and react to a raid. */
class HomeKit {
  readonly group = new THREE.Group();
  private readonly items: Array<{ node: THREE.Object3D; has: (p: PlayerState, s: GameSnapshot) => boolean }> = [];
  private readonly walls: Array<{ group: THREE.Group; panels: THREE.Group[]; mat: THREE.MeshStandardMaterial }> = [];
  private readonly turret = new THREE.Group();
  private readonly turretHead = new THREE.Group();
  private readonly laser: THREE.Mesh;
  private readonly dot: THREE.Mesh;
  private readonly muzzle: THREE.Mesh;
  private readonly jukebox: THREE.MeshStandardMaterial[];
  private readonly bars: THREE.Mesh[] = [];
  private readonly arcade: THREE.MeshStandardMaterial;
  private readonly statue: THREE.Object3D;
  private readonly alarm: THREE.MeshStandardMaterial;
  private yaw = Math.PI;
  private pitch = 0;
  private flash = 0;
  private kick = 0;
  private readonly aim = new THREE.Vector3();
  private readonly scorch = new THREE.Color(0x4a2f22);

  constructor(lib: MaterialLibrary) {
    this.group.name = 'home-kit';
    const place = (has: (p: PlayerState, s: GameSnapshot) => boolean, x: number, y: number, z: number, yaw: number, fn: (batch: GeometryBatch, parts: PartBuilder, g: THREE.Group) => void): THREE.Group => {
      const g = new THREE.Group();
      const batch = new GeometryBatch();
      const parts = new PartBuilder();
      fn(batch, parts, g);
      batch.build(g);
      if (!parts.isEmpty) parts.buildInto(g, lib.painted(0.5, 0.25));
      g.position.set(x, y, z);
      g.rotation.y = yaw;
      this.items.push({ node: g, has });
      this.group.add(g);
      return g;
    };
    const G = WALK_Y;
    const gold = lib.gold();
    const upgrade = (id: PlayerState['upgrades'][number]) => (p: PlayerState): boolean => p.upgrades.includes(id);

    // Safes stand against the west wall, doors toward the room
    const safe = (s: number, body: number, trim: THREE.Material, heavy: boolean) => (batch: GeometryBatch, parts: PartBuilder): void => {
      parts.box(body, 0, s / 2 + 0.05, 0, s * 0.92, s, s * 0.86);
      parts.box(0x20252b, 0, s / 2 + 0.05, s * 0.43, s * 0.82, s * 0.9, 0.05);
      parts.box(body, 0, s / 2 + 0.05, s * 0.47, s * 0.72, s * 0.8, 0.05);
      for (const k of [-1, 1]) for (const j of [-1, 1]) batch.cyl(trim, k * s * 0.38, 0.03, j * s * 0.34, 0.05, 0.06, 0.08, 10);
      batch.cyl(trim, s * 0.12, s * 0.66, s * 0.52, 0.09 * s, 0.11 * s, 0.05, 24, { rx: Math.PI / 2 });
      for (let i = 0; i < 3; i++) batch.box(trim, -s * 0.12, s * 0.5, s * 0.55, 0.32 * s, 0.028, 0.028, { rz: (i * Math.PI) / 3 });
      batch.cyl(trim, -s * 0.12, s * 0.5, s * 0.53, 0.045, 0.045, 0.08, 12, { rx: Math.PI / 2 });
      for (const k of [-0.3, 0.3]) batch.cyl(trim, s * 0.38, s * (0.55 + k), s * 0.48, 0.035, 0.035, 0.2 * s, 10);
      batch.box(lib.emissive(0x37e08c, 2.2), s * 0.12, s * 0.86, s * 0.5, 0.12, 0.03, 0.01, { cast: false });
      if (!heavy) return;
      for (const k of [-1, 1]) {
        batch.box(trim, k * s * 0.45, s / 2 + 0.05, s * 0.44, 0.05, s, 0.05);
        batch.box(trim, 0, s / 2 + 0.05 + k * s * 0.48, s * 0.44, s * 0.94, 0.05, 0.05);
      }
      batch.box(trim, 0, s + 0.1, 0, s * 0.98, 0.06, s * 0.92);
      batch.box(lib.cash(), -0.2, s + 0.2, 0, 0.4, 0.14, 0.2, { keepUv: true, ry: 0.2 });
      batch.box(gold, 0.3, s + 0.17, 0.05, 0.34, 0.09, 0.14, { keepUv: true });
    };
    place((p) => p.hasHomeSafe && !p.hasHomeSafeMk2, -13.2, G, -2.6, Math.PI / 2, safe(1.15, 0x46505b, lib.flat(0xb9c2cb, 0.3, 0.8), false));
    place((p) => p.hasHomeSafeMk2, -13.05, G, -2.6, Math.PI / 2, safe(1.55, 0x23262d, gold, true));

    // Jukebox: bubble tubes and an arched dome, back to the north wall
    const tubes = [0xff3d8b, 0xffae2a, 0x36e0ff].map((c) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1.6, roughness: 0.3 }));
    this.jukebox = tubes;
    const juke = place(upgrade('home_jukebox'), -1.4, G, -9.32, 0, (batch, parts, g) => {
      parts.box(0x6d2a1a, 0, 0.55, 0, 1.0, 1.1, 0.62);
      parts.cyl(0x6d2a1a, 0, 1.1, 0, 0.5, 0.5, 0.62, 32, { rx: Math.PI / 2 });
      batch.add(gold, new THREE.TorusGeometry(0.5, 0.03, 8, 28, Math.PI), 0, 1.1, 0.31);
      tubes.forEach((m, i) => {
        const r = 0.44 - i * 0.075;
        batch.add(m, new THREE.TorusGeometry(r, 0.03, 8, 28, Math.PI), 0, 1.1, 0.33, { cast: false });
        for (const s of [-1, 1]) batch.box(m, s * r, 0.68, 0.33, 0.055, 0.84, 0.05, { cast: false });
      });
      parts.box(0x1a1014, 0, 1.14, 0.3, 0.46, 0.3, 0.05);
      parts.cyl(0x101010, -0.02, 1.2, 0.335, 0.12, 0.12, 0.012, 24, { rx: Math.PI / 2 });
      batch.box(lib.emissive(0xfff0c8, 1.4), 0, 0.9, 0.33, 0.5, 0.12, 0.02, { cast: false });
      parts.box(0xd8b25a, 0, 0.42, 0.32, 0.52, 0.58, 0.03);
      for (let i = 0; i < 6; i++) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.44, 0.012), tubes[i % 3]);
        bar.position.set(-0.19 + i * 0.076, 0.2, 0.345);
        this.bars.push(bar);
        g.add(bar);
      }
    });
    juke.name = 'jukebox';

    place(upgrade('home_bar'), -7.1, G, -8.55, 0, () => undefined);
    const bar = this.items[this.items.length - 1].node as THREE.Group;
    {
      const batch = new GeometryBatch();
      const parts = new PartBuilder();
      buildBar(lib, batch, parts, 0, 0, 0, 2.2, 1.08, 0.7, 0, 1.0);
      batch.build(bar);
      parts.buildInto(bar, lib.painted(0.5, 0.1));
    }

    this.arcade = lib.canvas('arcade-screen', 256, 224, (ctx, w, h) => {
      ctx.fillStyle = '#050318';
      ctx.fillRect(0, 0, w, h);
      ctx.font = '900 22px Menlo, monospace';
      ctx.fillStyle = '#ffe14a';
      ctx.fillText('SCORE 020100', 14, 28);
      const bug = ['0100010', '1011101', '1111111', '1101011', '0100010'];
      for (let r = 0; r < 3; r++) for (let c = 0; c < 5; c++) bug.forEach((row, y) => [...row].forEach((v, x) => {
        if (v === '0') return;
        ctx.fillStyle = ['#3dff9a', '#ff4db0', '#36e0ff'][r];
        ctx.fillRect(24 + c * 44 + x * 4, 48 + r * 34 + y * 4, 4, 4);
      }));
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(118, 192, 22, 7);
      ctx.fillRect(127, 184, 4, 8);
      ctx.fillRect(127, 156, 3, 14);
    }, 1.4);
    place(upgrade('home_arcade'), 1.3, G, -6.4, -Math.PI / 2, (batch, parts) => {
      for (const s of [-1, 1]) {
        parts.box(0x2a1a5a, s * 0.4, 0.95, 0, 0.05, 1.9, 0.74);
        batch.box(lib.emissive(0xff4db0, 2), s * 0.43, 0.95, 0.37, 0.02, 1.86, 0.03, { cast: false });
      }
      parts.box(0x16122a, 0, 0.42, 0.02, 0.76, 0.84, 0.66);
      parts.box(0x16122a, 0, 1.3, -0.12, 0.76, 1.1, 0.42);
      parts.box(0x231c42, 0, 0.93, 0.28, 0.76, 0.08, 0.4, { rx: 0.18 });
      batch.add(this.arcade, new THREE.PlaneGeometry(0.62, 0.54), 0, 1.32, 0.13, { rx: -0.18, keepUv: true, cast: false });
      batch.add(lib.sign('BAY INVADERS', { width: 0.76, height: 0.24, background: '#160838', color: '#fff4a0', glow: '#ff4db0', border: '#36e0ff', emissive: 1.5 }), new THREE.PlaneGeometry(0.76, 0.24), 0, 1.76, 0.2, { keepUv: true, cast: false });
      parts.box(0x16122a, 0, 1.76, 0.02, 0.76, 0.26, 0.34);
      parts.cyl(0xc9d2d8, -0.2, 1.04, 0.3, 0.012, 0.012, 0.14, 8);
      parts.sphere(0xe63b2e, -0.2, 1.12, 0.3, 0.035);
      for (let i = 0; i < 3; i++) batch.cyl(lib.emissive([0xffd84a, 0x36c6ff, 0x3fe08a][i], 1.8), 0.04 + i * 0.1, 0.985, 0.32, 0.03, 0.03, 0.03, 12, { cast: false });
      for (const s of [-1, 1]) parts.box(0xffd84a, s * 0.12, 0.42, 0.36, 0.06, 0.12, 0.02);
    });

    // Solid-gold trophy: a masked runner hugging a money bag
    this.statue = place(upgrade('home_gold_statue'), 0.6, G, 8.3, 0, (batch) => {
      batch.box(lib.surface('marble', 0x2a2226, 0.25), 0, 0.2, 0, 1.5, 0.4, 1.5);
      batch.box(lib.surface('marble', 0xefe4d2, 0.3), 0, 0.62, 0, 1.1, 0.46, 1.1);
      batch.box(gold, 0, 0.42, 0, 1.24, 0.05, 1.24);
      batch.add(lib.sign('LEGEND', { width: 0.8, height: 0.2, background: '#3a2406', color: '#ffe7a8', border: '#e8b84a', font: 'serif', emissive: 0.8 }), new THREE.PlaneGeometry(0.8, 0.2), 0, 0.62, 0.556, { keepUv: true, cast: false });
      const y = 0.85;
      const limb = (x: number, py: number, z: number, r: number, len: number, rx: number, rz: number): void => {
        batch.add(gold, new THREE.CapsuleGeometry(r, len, 5, 12), x, y + py, z, { rx, rz });
      };
      limb(-0.11, 0.62, 0.17, 0.085, 0.34, -0.9, 0);
      limb(-0.11, 0.28, 0.2, 0.07, 0.36, 0.5, 0);
      limb(0.11, 0.55, -0.12, 0.085, 0.36, 0.55, 0);
      limb(0.11, 0.3, -0.38, 0.065, 0.34, 1.15, 0);
      batch.add(gold, new THREE.CapsuleGeometry(0.17, 0.4, 6, 16), 0, y + 1.08, 0.05, { rx: 0.2 });
      batch.add(gold, new THREE.SphereGeometry(0.14, 18, 14), 0, y + 1.6, 0.16);
      limb(-0.26, 1.22, 0.14, 0.055, 0.32, -0.7, 0.5);
      limb(0.27, 1.3, -0.1, 0.055, 0.34, 0.8, -0.5);
      batch.add(gold, new THREE.SphereGeometry(0.27, 18, 14), -0.36, y + 1.0, 0.36);
      batch.cyl(gold, -0.36, y + 1.3, 0.36, 0.05, 0.11, 0.14, 12);
      for (let i = 0; i < 4; i++) batch.cyl(lib.emissive(0xffd08a, 2.6), Math.cos(i * 1.57 + 0.78) * 0.62, 0.44, Math.sin(i * 1.57 + 0.78) * 0.62, 0.07, 0.07, 0.04, 12, { cast: false });
    });
    const statueGlow = new THREE.Mesh(new THREE.PlaneGeometry(5, 5), lib.streetPool(0xffb040, 0.5));
    statueGlow.rotation.x = -Math.PI / 2;
    statueGlow.position.y = 0.04;
    this.statue.add(statueGlow);

    // Perimeter alarm: a post at each side of the drive
    this.alarm = new THREE.MeshStandardMaterial({ color: 0x2a0808, emissive: 0xff3030, emissiveIntensity: 1 });
    for (const x of [3.2, 12.8]) place(upgrade('alarm_sensor'), x, G, 12.6, 0, (batch, parts) => {
      parts.cyl(0x3a4148, 0, 0.7, 0, 0.05, 0.07, 1.4, 10);
      parts.box(0xe8ecef, 0, 1.45, 0, 0.18, 0.24, 0.16);
      batch.cyl(this.alarm, 0, 1.64, 0, 0.06, 0.08, 0.14, 14, { cast: false });
    });

    for (const heavy of [false, true]) this.walls.push(this.buildBarricade(lib, heavy));

    /* Sentry gun */
    const tripod = new PartBuilder();
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.5;
      tripod.cyl(0x3a4148, Math.cos(a) * 0.27, 0.42, Math.sin(a) * 0.27, 0.03, 0.04, 0.96, 8, { rx: Math.sin(a) * 0.58, rz: -Math.cos(a) * 0.58 });
      tripod.cyl(0x22272c, Math.cos(a) * 0.53, 0.03, Math.sin(a) * 0.53, 0.09, 0.1, 0.05, 12);
    }
    tripod.cyl(0x59646f, 0, 0.88, 0, 0.12, 0.15, 0.2, 18);
    this.turret.add(tripod.mesh(lib.painted(0.45, 0.6)));
    const head = new PartBuilder();
    head.box(0x4e5b3c, 0, 0, 0.02, 0.3, 0.24, 0.5);
    head.box(0x3a452e, 0, 0.15, 0.04, 0.2, 0.08, 0.36);
    for (const s of [-1, 1]) {
      head.box(0x3a452e, s * 0.24, -0.02, 0.06, 0.16, 0.22, 0.32);
      head.box(0xd8b25a, s * 0.165, 0.02, -0.08, 0.03, 0.05, 0.2);
      head.cyl(0x15181c, s * 0.07, 0.01, -0.5, 0.026, 0.026, 0.62, 12, { rx: Math.PI / 2 });
      head.cyl(0x2b3036, s * 0.07, 0.01, -0.78, 0.038, 0.038, 0.09, 12, { rx: Math.PI / 2 });
    }
    head.box(0x22272c, 0, 0.0, -0.3, 0.24, 0.12, 0.12);
    this.turretHead.add(head.mesh(lib.painted(0.42, 0.45)));
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), lib.emissive(0xff2020, 4));
    eye.position.set(0, 0.12, -0.24);
    const beam = new THREE.CylinderGeometry(0.009, 0.009, 1, 6, 1, true);
    beam.rotateX(Math.PI / 2);
    beam.translate(0, 0, -0.5);
    const beamMat = new THREE.MeshBasicMaterial({ color: 0xff2a2a, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    this.laser = new THREE.Mesh(beam, beamMat);
    this.laser.position.copy(eye.position);
    const flare = (color: number, size: number): THREE.Mesh => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ color, map: lib.softGlow(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
      m.renderOrder = 6;
      return m;
    };
    this.dot = flare(0xff3030, 0.42);
    this.muzzle = flare(0xffc060, 0.9);
    this.muzzle.position.set(0, 0.01, -0.88);
    this.muzzle.visible = false;
    this.turretHead.position.y = TURRET_AXIS;
    this.turretHead.rotation.order = 'YXZ';
    this.turretHead.add(eye, this.laser, this.dot, this.muzzle);
    this.turret.add(this.turretHead);
    // On a mast behind the fence, between door and garage: the simulation fires from (0, 3.2, 4.9)
    this.turret.position.set(0, 3.2 - TURRET_AXIS, HOME_BARRICADE_SPEC.minZ - 0.25);
    const mast = new PartBuilder();
    const drop = this.turret.position.y - WALK_Y;
    mast.box(0x4a5560, 0, -drop / 2, 0, 0.34, drop, 0.34);
    mast.box(0x2d333a, 0, -0.03, 0, 1.3, 0.08, 1.3);
    mast.box(0x2d333a, 0, -drop + 0.06, 0, 0.9, 0.12, 0.9);
    for (let i = 0; i < 4; i++) mast.box(0x3a4148, Math.cos((i * Math.PI) / 2) * 0.32, -0.32, Math.sin((i * Math.PI) / 2) * 0.32, 0.07, 0.8, 0.07, { rz: i % 2 ? 0 : i ? 0.75 : -0.75, rx: i % 2 ? (i === 1 ? 0.75 : -0.75) : 0 });
    for (let i = 0; i < 4; i++) mast.box(i % 2 ? 0x17191c : 0xf0b429, 0, -drop + 0.4 + i * 0.16, 0, 0.36, 0.16, 0.36);
    this.turret.add(mast.mesh(lib.painted(0.6, 0.35)));
    this.group.add(this.turret);
  }

  /** Seven independent panels per wall, so damage can knock them crooked one at a time. */
  private buildBarricade(lib: MaterialLibrary, heavy: boolean): { group: THREE.Group; panels: THREE.Group[]; mat: THREE.MeshStandardMaterial } {
    const spec = HOME_BARRICADE_SPEC;
    const group = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: heavy ? 0.45 : 0.9, metalness: heavy ? 0.6 : 0 });
    const n = 7;
    const w = (spec.maxX - spec.minX) / n;
    const rnd = createRng(heavy ? 31 : 13);
    const panels: THREE.Group[] = [];
    for (let i = 0; i < n; i++) {
      const pb = new PartBuilder();
      if (heavy) {
        pb.box(0x59646f, 0, spec.height / 2, 0, w - 0.08, spec.height - 0.1, 0.12);
        for (let k = 0; k < 7; k++) pb.box(0x6b7681, -w / 2 + 0.35 + k * ((w - 0.7) / 6), spec.height / 2, 0.08, 0.16, spec.height - 0.3, 0.06);
        for (const y of [0.3, spec.height - 0.28]) pb.box(0x3a4148, 0, y, 0.12, w - 0.04, 0.16, 0.1);
        for (const s of [-1, 1]) pb.box(0x2d333a, s * (w / 2 - 0.06), spec.height / 2 + 0.1, 0, 0.16, spec.height + 0.2, 0.3);
        for (const s of [-1, 1]) pb.box(0x3a4148, s * (w / 2 - 0.3), 0.7, -0.45, 0.1, 1.7, 0.1, { rx: 0.62 });
        for (let k = 0; k < 6; k++) pb.box(k % 2 ? 0x17191c : 0xf0b429, -w / 2 + 0.4 + k * ((w - 0.8) / 5), 1.12, 0.13, 0.36, 0.2, 0.02, { rz: 0.6 });
        // Razor wire in overlapping loops
        for (let k = 0; k < 13; k++) pb.add(new THREE.TorusGeometry(0.17, 0.012, 5, 16), 0xb4bec6, -w / 2 + 0.16 + k * ((w - 0.32) / 12), spec.height + 0.17, 0, { ry: 1.2 + (k % 2) * 0.5 });
        for (let k = 0; k < 14; k++) pb.box(0xd4dadf, -w / 2 + 0.2 + k * ((w - 0.4) / 13), spec.height + 0.17 + Math.sin(k * 2.3) * 0.16, Math.cos(k * 2.3) * 0.16, 0.09, 0.012, 0.012, { rz: k });
      } else {
        for (let k = 0; k < 8; k++) {
          const h = spec.height - 0.05 - rnd() * 0.34;
          pb.box([0x9b7650, 0x86633f, 0xae8a62, 0x74573a][Math.floor(rnd() * 4)], -w / 2 + 0.25 + k * (w / 8), h / 2, (rnd() - 0.5) * 0.05, w / 8 - 0.05, h, 0.07, { rz: (rnd() - 0.5) * 0.04 });
        }
        for (const y of [0.5, 1.5]) pb.box(0x5f4830, 0, y, -0.08, w, 0.16, 0.08);
        pb.box(0x6d5338, 0, 1.0, 0.07, w * 1.02, 0.15, 0.05, { rz: i % 2 ? 0.22 : -0.22 });
        for (const s of [-1, 1]) pb.box(0x5f4830, s * (w / 2 - 0.1), 0.65, -0.42, 0.1, 1.5, 0.1, { rx: 0.6 });
      }
      const panel = new THREE.Group();
      const mesh = pb.mesh(mat);
      panel.add(mesh);
      panel.position.set(spec.minX + w * (i + 0.5), WALK_Y, (spec.minZ + spec.maxZ) / 2);
      panels.push(panel);
      group.add(panel);
    }
    group.visible = false;
    this.group.add(group);
    return { group, panels, mat };
  }

  update(s: GameSnapshot, events: readonly GameEvent[], t: number, dt: number): void {
    const p = s.player;
    const raid = s.raid;
    for (const i of this.items) i.node.visible = i.has(p, s);

    // Barricade: panels lean, sink and blacken as the wall loses health
    for (const e of events) {
      if (e.type === 'barricade_hit') this.kick = 1;
      else if (e.type === 'turret_fire') {
        this.flash = 0.05;
        // Stand wherever the simulation actually shoots from
        const base = this.turret.position;
        if (Math.hypot(e.from.x - base.x, e.from.z - base.z) > 1.1) base.set(e.from.x, Math.max(WALK_Y, e.from.y - TURRET_AXIS), e.from.z);
        this.aim.set(e.to.x, e.to.y, e.to.z);
      }
    }
    this.kick = Math.max(0, this.kick - dt * 5);
    const hp = raid.barricadeMaxHp > 0 ? clamp01(raid.barricadeHp / raid.barricadeMaxHp) : 0;
    this.walls.forEach((w, i) => {
      const on = raid.barricadeTier === i + 1 && raid.barricadeHp > 0;
      w.group.visible = on;
      if (!on) return;
      const damage = 1 - hp;
      w.mat.color.setRGB(1, 1, 1).lerp(this.scorch, damage * 0.65);
      w.mat.emissive.setRGB(1, 0.28, 0.08).multiplyScalar(this.kick * 0.35 + (hp < 0.35 ? 0.05 + 0.04 * Math.sin(t * 7) : 0));
      w.panels.forEach((panel, k) => {
        // Each panel gives way at its own threshold
        const loose = clamp01((damage - ((k * 3) % 7) * 0.1) * 2.2);
        panel.rotation.x = -loose * 0.24 - this.kick * 0.03 * Math.sin(k * 2 + t * 60);
        panel.rotation.z = loose * (k % 2 ? 0.07 : -0.06);
        panel.position.y = WALK_Y - loose * 0.16;
      });
    });

    // Sentry: slow sweep while idle, quick smooth tracking with a target
    const armed = raid.hasTurret || p.upgrades.includes('auto_turret');
    this.turret.visible = armed;
    if (armed) {
      const target = raid.turretTargetPos;
      const base = this.turret.position;
      let yaw = Math.PI + Math.sin(t * 0.5) * 0.9;
      let pitch = -0.32;
      let reach = 12;
      if (target) this.aim.set(target.x, target.y < 0.5 ? target.y + 1.1 : target.y, target.z);
      if (target || this.flash > 0) {
        const dx = this.aim.x - base.x;
        const dy = this.aim.y - base.y - TURRET_AXIS;
        const dz = this.aim.z - base.z;
        const flat = Math.hypot(dx, dz);
        yaw = Math.atan2(-dx, -dz);
        pitch = Math.atan2(dy, flat);
        reach = Math.hypot(flat, dy);
      }
      const turn = Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw));
      const k = 1 - Math.exp(-(target ? 11 : 2.5) * dt);
      this.yaw += turn * k;
      this.pitch += (pitch - this.pitch) * k;
      this.turretHead.rotation.set(this.pitch, this.yaw, 0);
      this.laser.visible = this.dot.visible = Boolean(target);
      this.laser.scale.z = Math.max(0.5, reach - 0.3);
      this.dot.position.set(0, 0.12, -Math.max(0.6, reach - 0.35));
      this.dot.scale.setScalar(0.9 + 0.25 * Math.sin(t * 24));
      this.flash = Math.max(0, this.flash - dt);
      this.muzzle.visible = this.flash > 0;
      this.muzzle.rotation.z = t * 40;
      this.turretHead.position.z = this.flash > 0 ? Math.cos(this.yaw) * 0.03 : 0;
    }

    const playing = p.jukeboxPlaying;
    const beat = playing ? Math.pow(1 - ((t * 1.6) % 1), 2) : 0;
    this.jukebox.forEach((m, i) => {
      m.emissiveIntensity = playing ? 1.6 + 1.8 * Math.pow(0.5 + 0.5 * Math.sin(t * 4 - i * 1.6), 2) + beat : 1.1;
    });
    this.bars.forEach((m, i) => {
      const v = playing ? 0.25 + 0.7 * Math.abs(Math.sin(t * (3.1 + i * 0.73) + i * 1.9)) * (0.6 + beat * 0.4) : 0.12;
      m.scale.y = v;
      m.position.y = 0.16 + v * 0.22;
    });
    this.arcade.emissiveIntensity = 1.3 + 0.2 * Math.sin(t * 9);
    this.alarm.emissiveIntensity = raid.active ? (Math.sin(t * 16) > 0 ? 6 : 0.4) : Math.sin(t * 2.4) > 0.92 ? 4 : 0.5;
  }
}

/** Motor yacht moored off the beach: the most visible thing money can buy. */
function buildYacht(lib: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();
  g.name = 'yacht';
  const batch = new GeometryBatch();
  const white = lib.flat(0xf7f8fa, 0.22, 0.05);
  const navy = lib.flat(0x14233f, 0.25, 0.15);
  const teak = lib.surface('wood', 0xb98a5c, 0.7);
  const glass = lib.tintedWindow(0x15303f);
  const warm = lib.roomWindow(0xffc27a, 2);
  // Hull drawn as a plan outline, bow toward +X
  const plan = (len: number, beam: number, bow: number): THREE.Shape => {
    const s = new THREE.Shape();
    s.moveTo(-len / 2, -beam / 2);
    s.lineTo(len / 2 - bow, -beam / 2);
    s.quadraticCurveTo(len / 2 - bow * 0.25, -beam * 0.36, len / 2, 0);
    s.quadraticCurveTo(len / 2 - bow * 0.25, beam * 0.36, len / 2 - bow, beam / 2);
    s.lineTo(-len / 2, beam / 2);
    return s;
  };
  const slab = (mat: THREE.Material, len: number, beam: number, bow: number, x: number, y: number, h: number): void => {
    const geo = new THREE.ExtrudeGeometry(plan(len, beam, bow), { depth: h, bevelEnabled: false, curveSegments: 14 });
    geo.rotateX(-Math.PI / 2);
    batch.add(mat, geo, x, y, 0);
  };
  slab(navy, 36, 7.6, 13, 0, -0.9, 1.5);
  slab(white, 37.4, 8.2, 14, 0.5, 0.6, 1.7);
  slab(lib.gold(), 37.5, 8.3, 14, 0.5, 1.5, 0.09);
  slab(teak, 36.6, 7.7, 13.6, 0.4, 2.3, 0.06);
  slab(white, 23, 6.6, 8, -2, 2.3, 2.4);
  slab(white, 24.4, 7.2, 8.6, -2.6, 4.7, 0.22);
  slab(white, 14.6, 5.6, 6, -3.4, 4.9, 2.1);
  slab(white, 17, 6.4, 6.6, -4.2, 7.0, 0.2);
  slab(white, 6.6, 4, 3, -4, 7.2, 1.2);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 9; i++) batch.box(i % 3 === 1 ? glass : warm, -11.4 + i * 1.75, 3.55, s * 3.31, 1.45, 1.1, 0.06, { cast: false });
    for (let i = 0; i < 5; i++) batch.box(i % 2 ? warm : glass, -9 + i * 1.8, 6.0, s * 2.81, 1.5, 0.95, 0.06, { cast: false });
    for (let i = 0; i < 7; i++) batch.add(warm, new THREE.CircleGeometry(0.24, 14), -13 + i * 3, 1.1, s * 4.12, { ry: s > 0 ? 0 : Math.PI, cast: false });
    batch.box(lib.neon(0x35d0ff, 3, 0.4), -5.5, 0.52, s * 4.0, 24, 0.07, 0.06, { cast: false });
    for (let i = 0; i < 13; i++) batch.cyl(lib.flat(0xdfe5ea, 0.2, 0.8), -17 + i * 2.1, 2.75, s * 3.9, 0.025, 0.025, 0.8, 6);
    batch.box(lib.flat(0xdfe5ea, 0.2, 0.8), -4.4, 3.15, s * 3.9, 25.4, 0.05, 0.05);
  }
  batch.box(glass, 1.75, 6.05, 0, 1.6, 0.95, 4.9, { cast: false });
  // Radar arch, jacuzzi, helipad mark on the foredeck, stern steps
  for (const s of [-1, 1]) batch.box(white, -7.6, 8.7, s * 1.8, 0.7, 2.6, 0.22, { rz: 0.24 });
  batch.box(white, -7.9, 9.9, 0, 0.9, 0.22, 3.9);
  batch.cyl(lib.flat(0xdfe5ea, 0.4, 0.3), -7.9, 10.2, 0, 0.5, 0.56, 0.3, 20);
  batch.cyl(white, 11, 2.6, 0, 1.3, 1.3, 0.5, 28);
  batch.cyl(lib.neon(0x3fe0ff, 1.8, 0.7), 11, 2.83, 0, 1.12, 1.12, 0.06, 28, { cast: false });
  batch.box(teak, -18.8, 0.7, 0, 2, 0.2, 7);
  batch.add(lib.sign('PALM LADY', { width: 6, height: 0.8, background: '#f7f8fa', color: '#1a2c4e', font: 'script', emissive: 0.4 }), new THREE.PlaneGeometry(6, 0.8), -18.26, 1.7, 0, { ry: -Math.PI / 2, keepUv: true, cast: false });
  const underglow = new THREE.PlaneGeometry(52, 22);
  underglow.rotateX(-Math.PI / 2);
  batch.add(lib.streetPool(0x2fc8ff, 0.42), underglow, 0, 0.35, 0, { keepUv: true, cast: false, receive: false });
  batch.build(g);
  return g;
}

/* ------------------------------------------------------------------ */
/* World assembly                                                      */
/* ------------------------------------------------------------------ */

const ROBBABLE: ReadonlySet<HeistNodeType> = new Set([
  'goods_shelf', 'register_valuables', 'jewelry_case', 'art_piece', 'safe', 'vault_door', 'back_door', 'gold_stack', 'bullion_case', 'breaker_box'
]);
const SEALED_IN_VAULT: ReadonlySet<HeistNodeType> = new Set(['gold_stack', 'bullion_case']);
const MARKER_COUNT = 3;
const INTERIOR_LIGHTS = 4;

/** Offshore, east of the pier. */
const YACHT = { x: 33, z: 206, yaw: 0.16 };

/** Owns all three maps; exactly one of `homeGroup` / `cityGroup` / `casinoGroup` is visible at a time. */
export class CityVisuals {
  readonly root = new THREE.Group();
  readonly homeGroup = new THREE.Group();
  readonly cityGroup = new THREE.Group();
  readonly casinoGroup = new THREE.Group();
  private map: MapId | null = null;
  private readonly roofs: Array<{ map: MapId; spec: EnterableBuildingSpec; group: THREE.Group }> = [];
  private readonly nodes = new Map<string, NodeVisual>();
  private readonly palms: PalmGrove;
  private readonly homePalms: PalmGrove;
  private readonly rack: GearRack | null;
  private readonly drums: WasherDrums;
  private readonly wheel: THREE.Group;
  private readonly ocean: Ocean;
  private readonly glassPanes = new Map<string, GlassPane>();
  private glassKey = '';
  private readonly policeLights: [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial];
  private readonly beacon: THREE.MeshStandardMaterial;
  private readonly beaconHalo: THREE.Sprite;
  private readonly interiorLights: THREE.PointLight[] = [];
  private readonly markers: Array<{ group: THREE.Group; arrow: THREE.Mesh; ring: THREE.Mesh }> = [];
  private readonly markerMat: THREE.MeshBasicMaterial;
  private lastNodeTime = 0;
  private readonly shells: HomeShell[] = [];
  private tier: HouseTier = 0;
  private wing: GarageWing | null = null;
  private garage: GarageTier = 0;
  private readonly boards: WantedBoard[];
  private readonly kit: HomeKit;
  private readonly yacht: THREE.Group;
  private readonly slots: SlotRig;
  private readonly jugglers: JugglerRig[];
  private readonly counter: MedalCounterRig;
  private readonly poker: PokerRig;
  private readonly baccarat: BaccaratRig;
  /** Clickable groups on the gaming floor, tagged with `pickKind` and `machineId`. */
  readonly pickRoots: THREE.Object3D[] = [];
  private readonly blackjack: BlackjackRig;
  private readonly roulette: RouletteRig;
  /** Seconds the slot bank keeps celebrating. */
  private party = 0;
  private readonly chase: THREE.MeshStandardMaterial[];
  private readonly searchlights: THREE.Mesh[] = [];
  private night = 0;
  private readonly tint = new THREE.Color();

  constructor(lib: MaterialLibrary, sunDir: THREE.Vector3) {
    this.root.name = 'world';
    this.homeGroup.name = 'home';
    this.cityGroup.name = 'palm-bay';
    this.casinoGroup.name = 'golden-palm';
    this.root.add(this.homeGroup, this.cityGroup, this.casinoGroup);
    this.chase = chaseMaterials(lib);

    this.rack = this.buildHome(lib);
    this.homePalms = new PalmGrove(lib, createRng(77), [[-17, 9.5], [-12.4, 14.6], [17.2, -14.4], [-19, -6], [31.6, 13.8]]);
    this.kit = new HomeKit(lib);
    this.homeGroup.add(this.homePalms.group, this.kit.group);
    this.buildCasino(lib);
    this.slots = new SlotRig(lib);
    this.jugglers = JUGGLER_MACHINE_SPECS.map((spec) => new JugglerRig(lib, spec));
    for (const j of this.jugglers) this.pickRoots.push(j.box, j.eject);
    this.counter = new MedalCounterRig(lib);
    this.poker = new PokerRig(lib);
    this.baccarat = new BaccaratRig(lib);
    this.blackjack = new BlackjackRig(lib);
    this.roulette = new RouletteRig(lib);
    this.casinoGroup.add(this.counter.group, this.slots.group, this.blackjack.group, this.roulette.group, this.poker.group, this.baccarat.group, ...this.jugglers.map((j) => j.group));

    const rnd = createRng(1987);
    const batch = new GeometryBatch();
    const parts = new PartBuilder();
    buildGround(lib, batch);
    buildRoadMarkings(lib, batch);
    buildPlaza(lib, batch);
    for (const b of CITY_LAYOUT.enterableBuildings) this.addBuilding(lib, batch, parts, b, rnd);
    for (const b of CITY_LAYOUT.decorativeBuildings) buildDecorative(lib, batch, b, rnd);
    this.boards = exteriorProps('wanted_board').map((p, i) => new WantedBoard(lib, p, 300 + i * 17));
    this.cityGroup.add(...this.boards.map((b) => b.group));
    const halos: number[] = [];
    buildStreetProps(lib, batch, parts, rnd, halos);
    buildStreetDetail(lib, batch, parts, createRng(616));
    buildDesert(lib, batch, parts, rnd);
    this.wheel = buildBeach(lib, batch, parts, rnd, halos);
    batch.build(this.cityGroup, CELL);
    const shade = new ContactShade();
    shadeCity(shade);
    shade.build(this.cityGroup, lib);
    parts.buildInto(this.cityGroup, lib.painted(0.8, 0.02), CELL);
    this.cityGroup.add(this.wheel);

    this.yacht = buildYacht(lib);
    this.yacht.position.set(YACHT.x, 0, YACHT.z);
    this.yacht.rotation.y = YACHT.yaw;
    this.yacht.visible = false;
    this.cityGroup.add(this.yacht);
    // Searchlights over the Golden Palm, only while it is dark
    const beam = new THREE.CylinderGeometry(4.6, 0.5, 90, 20, 1, true);
    beam.translate(0, 45, 0);
    const beamColors = new Float32Array(beam.getAttribute('position').count * 3);
    for (let i = 0; i < beamColors.length / 3; i++) beamColors.fill(beam.getAttribute('position').getY(i) > 45 ? 0 : 1, i * 3, i * 3 + 3);
    beam.setAttribute('color', new THREE.BufferAttribute(beamColors, 3));
    const beamMat = lib.material('searchlight', () => lib.nightGlow(new THREE.MeshBasicMaterial({ color: 0xffe0a8, vertexColors: true, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }), 0, 0.075));
    for (const x of [-9.5, 9.5]) {
      const m = new THREE.Mesh(beam, beamMat);
      m.position.set(x, 15, 142);
      m.renderOrder = 3;
      this.searchlights.push(m);
      this.cityGroup.add(m);
    }

    this.palms = new PalmGrove(lib, rnd, exteriorProps('palm').map(({ pos }) => [pos.x, pos.z]));
    this.drums = new WasherDrums(lib, CITY_LAYOUT.enterableBuildings.flatMap((b) => b.interiorProps));
    this.ocean = createOcean(lib, sunDir);
    this.cityGroup.add(this.palms.group, this.drums.mesh, this.ocean.mesh, this.ocean.swash, createHalos(lib, halos));

    const glassRnd = createRng(4711);
    for (const [layout, group] of [[CITY_LAYOUT, this.cityGroup], [CASINO_LAYOUT, this.casinoGroup]] as const) {
      for (const b of layout.enterableBuildings) for (const w of b.walls) {
        if (!w.isGlass || !w.glassId) continue;
        const pane = createGlassPane(lib, b, w, glassRnd);
        this.glassPanes.set(w.glassId, pane);
        group.add(pane.intact, pane.broken);
      }
    }

    // Harbor Corp's beacon: a halo that reads at any distance
    this.beacon = harborBeacon(lib);
    this.beaconHalo = new THREE.Sprite(lib.material('harbor-halo', () => new THREE.SpriteMaterial({ map: lib.softGlow(), color: 0x2affb0, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending })));
    const office = CITY_LAYOUT.enterableBuildings.find((b) => b.id === 'shell_office');
    if (office) {
      this.beaconHalo.position.set((office.bounds.minX + office.bounds.maxX) / 2, office.height + 0.32 + HARBOR_LIFT + 5 + 5.4, (office.bounds.minZ + office.bounds.maxZ) / 2);
      this.cityGroup.add(this.beaconHalo);
    }

    // Police HQ rooftop light bar
    this.policeLights = [0xff2838, 0x2a6bff].map(
      (c) => new THREE.MeshStandardMaterial({ color: 0x181818, emissive: c, emissiveIntensity: 1 })
    ) as [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial];
    const hq = CITY_LAYOUT.decorativeBuildings.find((b) => b.isPolicePrecinct);
    if (hq) {
      const pb = new GeometryBatch();
      for (let i = 0; i < 6; i++) {
        const z = (hq.bounds.minZ + hq.bounds.maxZ) / 2 + (i - 2.5) * 2;
        pb.cyl(this.policeLights[i % 2], hq.bounds.minX - 0.1, hq.height + 1.35, z, 0.32, 0.36, 0.6, 14, { cast: false });
      }
      pb.build(this.cityGroup);
    }

    for (const [layout, group] of [[HOME_LAYOUT, this.homeGroup], [CITY_LAYOUT, this.cityGroup], [CASINO_LAYOUT, this.casinoGroup]] as const) {
      for (const spec of layout.heistNodes) {
        const v = createNodeVisual(lib, layout.enterableBuildings, spec);
        this.nodes.set(spec.id, v);
        group.add(v.group);
      }
    }

    // Constant light count keeps shader programs stable; intensities are re-assigned per frame.
    for (let i = 0; i < INTERIOR_LIGHTS; i++) {
      const l = new THREE.PointLight(0xffe2b0, 0, 24, 1.7);
      this.interiorLights.push(l);
      this.root.add(l);
    }

    this.markerMat = new THREE.MeshBasicMaterial({ color: 0xffc83d, transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
    const arrowGeo = new THREE.ConeGeometry(0.17, 0.34, 4);
    arrowGeo.rotateX(Math.PI);
    const ringGeo = new THREE.RingGeometry(0.3, 0.37, 32);
    ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < MARKER_COUNT; i++) {
      const group = new THREE.Group();
      const arrow = new THREE.Mesh(arrowGeo, this.markerMat);
      const ring = new THREE.Mesh(ringGeo, this.markerMat);
      group.add(arrow, ring);
      group.visible = false;
      group.renderOrder = 5;
      this.markers.push({ group, arrow, ring });
      this.root.add(group);
    }
    this.setMap('city');
  }

  private addBuilding(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, spec: EnterableBuildingSpec, rnd: Rng): void {
    const group = buildEnterable(lib, batch, parts, spec, rnd);
    this.roofs.push({ map: 'city', spec, group });
    this.cityGroup.add(group);
  }

  private buildHome(lib: MaterialLibrary): GearRack | null {
    const rnd = createRng(420);
    const batch = new GeometryBatch();
    const parts = new PartBuilder();
    buildHomeGrounds(lib, batch, parts, rnd);
    let rack: GearRack | null = null;
    for (const b of HOME_LAYOUT.enterableBuildings) {
      for (const p of b.interiorProps) buildProp(lib, batch, parts, b, p, rnd);
      dressInterior(lib, batch, parts, b, rnd);
      for (const tier of [0, 1, 2] as const) {
        const shell = buildHomeShell(lib, b, tier);
        shell.group.visible = tier === this.tier;
        this.shells.push(shell);
        this.homeGroup.add(shell.group);
        this.roofs.push({ map: 'home', spec: b, group: shell.roof });
      }
      const prop = b.interiorProps.find((p) => p.kind === 'weapon_rack');
      if (prop) rack = new GearRack(lib, prop);
    }
    batch.build(this.homeGroup);
    const shade = new ContactShade();
    for (const b of HOME_LAYOUT.enterableBuildings) {
      shadeWalls(shade, b.walls.filter((w) => !w.dynamicId));
      shadeProps(shade, b.interiorProps);
      this.wing = new GarageWing(lib, b);
      this.homeGroup.add(this.wing.group);
      for (const s of this.wing.stages) this.roofs.push({ map: 'home', spec: s.spec, group: s.roof });
    }
    shade.build(this.homeGroup, lib);
    parts.buildInto(this.homeGroup, lib.painted(0.8, 0.02));
    if (rack) this.homeGroup.add(rack.group);
    return rack;
  }

  private buildCasino(lib: MaterialLibrary): void {
    const batch = new GeometryBatch();
    const parts = new PartBuilder();
    const rnd = createRng(777);
    for (const b of CASINO_LAYOUT.enterableBuildings) {
      const roof = buildCasinoHall(lib, batch, parts, b, rnd);
      this.roofs.push({ map: 'casino', spec: b, group: roof });
      this.casinoGroup.add(roof);
    }
    batch.build(this.casinoGroup);
    const shade = new ContactShade();
    for (const b of CASINO_LAYOUT.enterableBuildings) {
      shadeWalls(shade, b.walls);
      shadeProps(shade, b.interiorProps);
    }
    shade.build(this.casinoGroup, lib);
    parts.buildInto(this.casinoGroup, lib.painted(0.55, 0.12));
  }

  /** Poses the gaming rigs exactly as the simulation describes them. */
  updateCasino(casino: CasinoState, focus: Vec3, t: number, dt: number): void {
    this.slots.update(casino, t);
    shimmerMedals(t);
    for (const rig of this.jugglers) {
      const m = casino.jugglerMachines?.find((j) => j.id === rig.id);
      if (m) rig.update(m, focus, t, dt);
    }
    if (casino.poker) this.poker.update(casino.poker, dt);
    if (casino.baccarat) this.baccarat.update(casino.baccarat, dt);
    this.blackjack.update(casino, dt);
    this.roulette.update(casino, t, dt);
  }

  setMap(map: MapId): void {
    if (map === this.map) return;
    this.map = map;
    this.homeGroup.visible = map === 'home';
    this.cityGroup.visible = map === 'city';
    this.casinoGroup.visible = map === 'casino';
  }

  /** Called when the hour moved. Lamps, signs and windows follow through the shared night-glow materials. */
  setDaylight(d: Daylight): void {
    this.night = d.night;
    this.ocean.setDaylight(d);
  }

  /** Everything driven by what the player owns, plus the raid and the gaming tables. */
  updateLive(s: GameSnapshot, events: readonly GameEvent[], t: number, dt: number): void {
    const tier = s.player.houseTier;
    if (tier !== this.tier) {
      this.tier = tier;
      this.shells.forEach((shell, i) => (shell.group.visible = i === tier));
    }
    const garage = s.player.garageTier ?? 0;
    if (garage !== this.garage) {
      this.garage = garage;
      this.wing?.show(garage);
      for (const shell of this.shells) shell.east.visible = garage < 1;
    }
    for (const b of this.boards) b.update(s.player.isWantedCriminal === true);
    if (this.map === 'home') this.kit.update(s, events, t, dt);
    else if (this.map === 'casino') {
      this.counter.update(s, dt);
      for (const e of events) if (e.type === 'casino_result' && e.delta > 0) this.party = e.jackpot ? 5 : 1.6;
      this.party = Math.max(0, this.party - dt);
    } else {
      const owned = s.player.ownedBusinesses.includes('biz_yacht');
      this.yacht.visible = owned;
      if (owned) {
        this.yacht.position.y = Math.sin(t * 0.55) * 0.14;
        this.yacht.rotation.set(Math.sin(t * 0.47) * 0.012, YACHT.yaw, Math.sin(t * 0.4 + 1) * 0.008);
      }
    }
    // Marquee bulbs run in threes; a win sends them wild
    const speed = this.party > 0 ? 16 : 5;
    const base = this.map === 'city' ? 0.9 + this.night * 2.4 : 2.4;
    this.chase.forEach((m, i) => {
      const k = Math.max(0, Math.cos(t * speed - (i * Math.PI * 2) / 3));
      m.emissiveIntensity = base * (0.25 + 1.25 * k * k) * (this.party > 0 ? 1.5 : 1);
    });
  }

  update(t: number, camera: THREE.Vector3, focus: Vec3): void {
    const map = this.map ?? 'city';
    if (map === 'city') {
      this.palms.update(t);
      this.ocean.time.value = t;
      if (Math.abs(focus.x + 20) < 60 && Math.abs(focus.z + 37) < 60) this.drums.update(t);
      this.wheel.rotation.z = t * 0.07;
      for (const c of this.wheel.userData.cabins as THREE.Object3D[]) c.rotation.z = -this.wheel.rotation.z;
      const phase = (t * 1.8) % 1;
      this.policeLights[0].emissiveIntensity = phase < 0.5 ? 4 : 0.3;
      this.policeLights[1].emissiveIntensity = phase < 0.5 ? 0.3 : 4;
      // Double flash every two seconds
      const beat = (t * 0.5) % 1;
      const flash = Math.exp(-(((beat - 0.1) / 0.045) ** 2)) + Math.exp(-(((beat - 0.3) / 0.045) ** 2));
      this.beacon.emissiveIntensity = 0.5 + flash * 6;
      this.beaconHalo.scale.setScalar(5 + flash * 11);
      this.beaconHalo.material.opacity = 0.16 + flash * 0.7;
      this.searchlights.forEach((m, i) => {
        m.rotation.set(-0.42 + Math.sin(t * 0.31 + i * 2) * 0.16, 0, (i ? -1 : 1) * (0.3 + Math.sin(t * 0.23 + i) * 0.34));
      });
    } else if (map === 'home') this.homePalms.update(t);

    const byDistance = LIGHT_ANCHORS[map].filter((a) => (a.garage ?? 0) <= this.garage).map((a) => ({ a, d: Math.hypot(a.x - focus.x, a.z - focus.z) })).sort((p, q) => p.d - q.d);
    this.interiorLights.forEach((l, i) => {
      const hit = byDistance[i];
      const home = map === 'home' ? HOME_LIGHTING[this.tier] : null;
      l.intensity = hit ? hit.a.power * (home?.power ?? 1) * clamp01((62 - hit.d) / 18) : 0;
      if (!hit) return;
      l.position.set(hit.a.x, hit.a.y, hit.a.z);
      l.color.setHex(hit.a.color);
      if (home) l.color.lerp(this.tint.setHex(home.tint), 0.55);
    });
    if (map === 'casino') {
      // More lamps than lights: the last one to qualify fades in and out instead of popping
      const edge = byDistance[this.interiorLights.length]?.d ?? Infinity;
      this.interiorLights.forEach((l, i) => (l.intensity *= clamp01((edge - byDistance[i].d) / 3.5)));
      // The nearest lit GOGO! lamp borrows the farthest hall light, which has nothing to show from this corner
      let lit: JugglerRig | null = null;
      for (const j of this.jugglers) if (j.lampGlow > 0.01 && j.distance < 9 && (!lit || j.distance < lit.distance)) lit = j;
      if (lit) {
        const spare = this.interiorLights[this.interiorLights.length - 1];
        spare.intensity = lit.lampGlow * 0.35;
        spare.color.copy(lit.lampColor);
        fromJuggler(lit.at, JUGGLER_LAMP.x, JUGGLER_LAMP.y, JUGGLER_LAMP.z + 0.3, spare.position);
      }
    }

    // Defensive: a camera above a roof while the player is under it would see nothing but tiles.
    for (const { map: owner, spec, group } of this.roofs) {
      if (owner === map) group.visible = !(camera.y > spec.height - 0.1 && inRect(spec.bounds, focus.x, focus.z) && inRect(spec.bounds, camera.x, camera.z, 1.5));
    }
  }

  /** Matches every storefront to the snapshot: smashed ids show their jagged frame, all others are whole. */
  updateGlass(brokenIds: readonly string[]): void {
    const key = brokenIds.join('|');
    if (key === this.glassKey) return;
    this.glassKey = key;
    const smashed = new Set(brokenIds);
    for (const [id, pane] of this.glassPanes) {
      const gone = smashed.has(id);
      pane.intact.visible = !gone;
      pane.broken.visible = gone;
    }
  }

  updateNodes(s: GameSnapshot, t: number, playerPos?: Vec3): void {
    const dt = Math.min(0.1, Math.max(0, t - this.lastNodeTime));
    this.lastNodeTime = t;
    this.rack?.update(s.player);
    const near: Array<{ v: NodeVisual; d: number }> = [];
    const vaultOpen = s.nodes.some((n) => n.type === 'vault_door' && n.status === 'looted');
    const dark = new Set(s.cameras.filter((c) => c.powerOffRemaining > 0).map((c) => c.buildingId));
    for (const n of s.nodes) {
      const v = this.nodes.get(n.id);
      if (!v) continue;
      const powerCut = v.feeds !== undefined && dark.has(v.feeds);
      v.update(n, t, dt, { t, dt, powerCut });
      if (!playerPos || n.status !== 'ready' || !ROBBABLE.has(n.type) || powerCut) continue;
      if (SEALED_IN_VAULT.has(n.type) && !vaultOpen) continue;
      const d = Math.hypot(n.pos.x - playerPos.x, n.pos.z - playerPos.z);
      if (d < 17) near.push({ v, d });
    }
    near.sort((a, b) => a.d - b.d);
    const pulse = 0.5 + 0.5 * Math.sin(t * 4.5);
    this.markerMat.opacity = 0.6 + pulse * 0.4;
    this.markers.forEach((m, i) => {
      const hit = near[i];
      m.group.visible = Boolean(hit);
      if (!hit) return;
      const p = hit.v.group.position;
      const out = hit.v.markerOffset;
      m.group.position.set(p.x + (out?.x ?? 0), p.y + hit.v.markerY, p.z + (out?.z ?? 0));
      m.group.scale.setScalar(i === 0 ? 1.25 : 0.85);
      m.arrow.position.y = 0.12 + pulse * 0.14;
      m.arrow.rotation.y = t * 2;
      m.ring.position.y = -0.14;
      m.ring.scale.setScalar(0.8 + pulse * 0.5);
    });
  }

  dispose(): void {
    for (const b of this.boards) b.dispose();
    disposeObject(this.root);
    this.root.clear();
  }
}

export function createCity(lib: MaterialLibrary, sunDir: THREE.Vector3): CityVisuals {
  return new CityVisuals(lib, sunDir);
}
