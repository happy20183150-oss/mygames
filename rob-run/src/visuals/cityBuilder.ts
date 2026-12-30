import * as THREE from 'three';
import { CITY_LAYOUT, HOME_LAYOUT } from '../world/cityLayout';
import type {
  BackDoorSpec,
  DecorativeBuildingSpec,
  EnterableBuildingId,
  EnterableBuildingSpec,
  GameSnapshot,
  HeistNodeSpec,
  HeistNodeState,
  HeistNodeType,
  InteriorPropSpec,
  MapId,
  PlayerState,
  Vec3,
  WallSegment
} from '../types/contracts';
import {
  GeometryBatch,
  MaterialLibrary,
  PartBuilder,
  buildPistol,
  buildSmg,
  buildSuppressor,
  clamp01,
  createRng,
  damp,
  disposeObject,
  type Rng,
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
  if (map === 'home') return WALK_Y;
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
  { minX: 151.4, maxX: 158.6, minZ: -141, maxZ: -90 },
  { minX: -85, maxX: -67, minZ: 42, maxZ: 70 },
  { minX: 106, maxX: 121, minZ: 41, maxZ: 70 },
  { minX: -84, maxX: -67, minZ: -50, maxZ: -26 },
  { minX: 163, maxX: 189, minZ: 68, maxZ: 92 },
  { minX: -188, maxX: -160, minZ: 76, maxZ: 96 }
];

const LAWNS: Rect[] = [
  { minX: -36, maxX: -14, minZ: -17, maxZ: 0 },
  { minX: 14, maxX: 33, minZ: -20, maxZ: 0 },
  { minX: -122, maxX: -90, minZ: -14, maxZ: 0 },
  { minX: -34, maxX: 34, minZ: 80, maxZ: 94 },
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

/** Flush mosaic splash-pad in the middle of Uptown Plaza: a landmark you can drive across. */
function buildPlaza(lib: MaterialLibrary, batch: GeometryBatch): void {
  const x = 0;
  const z = -8;
  const ring = (inner: number, outer: number, mat: THREE.Material, y: number): void => {
    const geo = new THREE.RingGeometry(inner, outer, 56);
    geo.rotateX(-Math.PI / 2);
    batch.add(mat, geo, x, y, z, { cast: false });
  };
  ring(0, 11, lib.overlay(lib.surface('tile', 0xe9d3ae, 0.8)), WALK_Y + 0.008);
  ring(9.6, 10.3, lib.overlay(lib.flat(0xc8553d, 0.8), 2), WALK_Y + 0.012);
  ring(6.9, 7.5, lib.overlay(lib.flat(0x1f9c98, 0.6), 2), WALK_Y + 0.012);
  ring(0, 6.6, lib.overlay(lib.flat(0x56c9cf, 0.12, 0.25), 2), WALK_Y + 0.012);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const geo = new THREE.CircleGeometry(0.55, 4);
    geo.rotateX(-Math.PI / 2);
    batch.add(lib.overlay(lib.flat(0xf3b63a, 0.7), 2), geo, x + Math.cos(a) * 8.6, WALK_Y + 0.012, z + Math.sin(a) * 8.6, { ry: -a, cast: false });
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
  art_gallery: 0x23262c
};
const GLASS_TINT: Partial<Record<EnterableBuildingId, [number, number]>> = {
  jewelry_store: [0xf5dfb2, 0.22],
  laundromat: [0x9defff, 0.24],
  shell_office: [0x1c3340, 0.6]
};

/** Cladding other than the default sun-bleached stucco. */
const CLADDING: Partial<Record<string, SurfaceKind>> = {
  pawn_shop: 'brick',
  west_apts: 'brick',
  alley_shops_c: 'brick',
  mid_shops_s: 'brick',
  dock_warehouse: 'metal',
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

function buildWall(lib: MaterialLibrary, batch: GeometryBatch, b: EnterableBuildingSpec, w: WallSegment): void {
  const f = wallFrame(w);
  const wallMat = wallSurface(lib, b.id, b.wallColor);
  const frame = lib.flat(FRAME_COLOR[b.id] ?? 0x3a3128, 0.5, 0.25);
  const [glassTint, glassOpacity] = GLASS_TINT[b.id] ?? [0xa9dbe6, 0.22];
  const accent = lib.flat(b.accentColor, 0.6, 0.1);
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
    const sill = tall ? 1.5 : 1.25;
    const head = tall ? 5.0 : 2.95;
    const winW = tall ? 1.7 : 1.9;
    const n = Math.max(1, Math.floor((len - 1.4) / (tall ? 4.2 : 3.6)));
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
  laundromat: { background: '#063844', color: '#c8fbff', glow: '#12dcff', border: '#22e6ff', emissive: 1.25 },
  shell_office: { background: '#0c1218', color: '#d5fff0', glow: '#10b981', border: '#1f6f57', emissive: 0.75 }
};

type LightAnchor = { x: number; y: number; z: number; color: number; power: number };

/** Interior fill lights; the pool below follows whichever are closest to the player. */
const LIGHT_ANCHORS: Record<MapId, LightAnchor[]> = {
  home: [
    { x: -6.4, y: 3.5, z: -3.2, color: 0xffcf96, power: 34 },
    { x: -10, y: 2.4, z: -5.6, color: 0x9dffc8, power: 5 },
    { x: 8, y: 3.7, z: -3.4, color: 0xfff1d6, power: 40 },
    { x: 11.4, y: 2.6, z: -6.5, color: 0xffd9a0, power: 14 }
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
    { x: 18, y: 2.7, z: 73.6, color: 0xffb765, power: 12 }
  ]
};

const WASHER_PITCH = 1.24;
const SHOP_PALETTE = [0xe4573d, 0xf3b63a, 0x2f9e78, 0x3b82c4, 0xf4ede0, 0xd9478a, 0x7bb342];
const MEDICAL_PALETTE = [0xf7fbff, 0x5cc4e8, 0x9bd8b8, 0xf2a7b5, 0x3e8fd0, 0xffffff, 0xe8dff5];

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
      const palette = b.id === 'pharmacy' ? MEDICAL_PALETTE : SHOP_PALETTE;
      parts.box(p.color, x, y, z, sx, sy, 0.08);
      for (const e of [-1, 1]) parts.box(0x4a5560, x + e * (sx / 2 - 0.04), y, z, 0.08, sy, sz);
      for (let l = 0; l < 4; l++) {
        const ly = bottom + 0.12 + l * (sy - 0.18) * 0.27;
        parts.box(0xc5ccd3, x, ly, z, sx - 0.1, 0.05, sz - 0.06);
        for (const side of [-1, 1]) {
          let cx = x - sx / 2 + 0.2;
          while (cx < x + sx / 2 - 0.25) {
            const w = 0.14 + rnd() * 0.16;
            const h = 0.16 + rnd() * 0.18;
            const color = palette[Math.floor(rnd() * palette.length)];
            if (rnd() > 0.55) parts.cyl(color, cx + w / 2, ly + 0.03 + h / 2, z + side * 0.27, w * 0.42, w * 0.42, h, 8);
            else parts.box(color, cx + w / 2, ly + 0.03 + h / 2, z + side * 0.27, w, h, 0.26);
            cx += w + 0.05;
          }
        }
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
        parts.cyl(0xd7563f, along * 0.36, sy + 0.07, -0.2, 0.05, 0.045, 0.14);
        parts.box(0xefe6d2, -along * 0.33, sy + 0.015, 0.1, 0.3, 0.02, 0.4, { ry: 0.3 });
      });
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
    case 'bed': {
      const wood = lib.surface('wood', 0x7a4e32, 0.7);
      // Headboard against the south wall
      fixture(batch, parts, x, bottom, z, Math.PI, () => {
        batch.box(wood, 0, 0.16, 0, sx, 0.32, sz);
        parts.box(0xf5efe2, 0, 0.44, 0, sx - 0.1, 0.3, sz - 0.1);
        parts.box(p.color, 0, 0.5, sz * 0.16, sx - 0.04, 0.3, sz * 0.64);
        parts.box(0xe9a23b, 0, 0.53, -sz * 0.13, sx - 0.02, 0.28, 0.26);
        for (const s of [-1, 1]) parts.capsule(0xffffff, s * sx * 0.23, sy + 0.03, -sz * 0.36, 0.17, 0.5, { rz: Math.PI / 2 });
        batch.box(wood, 0, 0.75, -sz / 2 - 0.05, sx + 0.1, 1.5, 0.12);
      });
      break;
    }
    case 'sofa': {
      // Local +Z is the seat front; the living-room sofa faces the coffee table to the west
      fixture(batch, parts, x, bottom, z, -Math.PI / 2, () => {
        const w = sz;
        const d = sx;
        const fabric = p.color;
        parts.box(fabric, 0, 0.24, 0.04, w, 0.3, d - 0.08);
        parts.box(fabric, 0, 0.55, -d / 2 + 0.16, w, 0.62, 0.3, { rx: -0.1 });
        for (const s of [-1, 1]) {
          parts.box(fabric, s * (w / 2 - 0.14), 0.4, 0.02, 0.28, 0.5, d - 0.04);
          parts.cyl(fabric, s * (w / 2 - 0.14), 0.65, 0.02, 0.15, 0.15, d - 0.04, 12, { rx: Math.PI / 2 });
          for (const k of [-1, 1]) parts.cyl(0x5a3b26, s * (w / 2 - 0.18), 0.05, k * (d / 2 - 0.16), 0.035, 0.025, 0.1, 8);
        }
        for (const s of [-1, 1]) {
          parts.box(0x5a6880, s * 0.62, 0.44, 0.12, 1.18, 0.16, d - 0.42);
          parts.box(0x5a6880, s * 0.62, 0.68, -0.18, 1.16, 0.4, 0.16, { rx: -0.16 });
        }
        parts.box(0xe39a3b, -0.92, 0.68, 0.0, 0.42, 0.4, 0.14, { rx: -0.35, rz: 0.12 });
        parts.box(0xc8553d, 0.94, 0.68, 0.02, 0.4, 0.38, 0.14, { rx: -0.35, rz: -0.16 });
      });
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
      // Coffee-table clutter: map, mugs and an empty pizza box
      parts.box(0xf3e9d0, x, top + 0.006, z - 0.2, 0.8, 0.012, 0.9, { ry: 0.12 });
      parts.box(0xc8553d, x + 0.02, top + 0.014, z - 0.24, 0.5, 0.006, 0.05, { ry: 0.5 });
      parts.cyl(0xf4ede0, x - 0.36, top + 0.06, z + 0.4, 0.05, 0.045, 0.11, 12);
      parts.cyl(0x3b82c4, x + 0.32, top + 0.06, z + 0.22, 0.05, 0.045, 0.11, 12);
      parts.box(0xd9b98a, x + 0.12, top + 0.03, z + 0.62, 0.46, 0.05, 0.42, { ry: -0.3 });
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
        batch.ground(lib.overlay(lib.surface('wood', color, 1), 3 + i), x - w / 2, x + w / 2, z - d / 2, z + d / 2, fy + i * 0.003);
      };
      layer(p.color, sx, sz, 0);
      layer(0xe0b06a, sx - 0.5, sz - 0.5, 1);
      layer(0x9a4a38, sx - 0.72, sz - 0.72, 2);
      for (let i = 0; i < 5; i++) {
        const geo = new THREE.CircleGeometry(0.5, 4);
        geo.rotateX(-Math.PI / 2);
        batch.add(lib.overlay(lib.flat(i % 2 ? 0xe0b06a : 0x2f7f86, 1), 7), geo, x - sx / 2 + 1.1 + i * ((sx - 2.2) / 4), fy + 0.012, z, { cast: false });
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
  }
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
  ctx.fillText('盗む → 売る → 洗う！', 388, 348);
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

function dressInterior(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, b: EnterableBuildingSpec, rnd: Rng): void {
  switch (b.id) {
    case 'home_house':
      dressHome(lib, batch, parts);
      break;
    case 'corner_store': {
      // Wall of illuminated drink fridges along the north wall
      // (split around the service door at x = -102)
      for (const [i, x] of [-107.7, -105.6, -99.3, -97.2, -95.1].entries()) {
        const z = b.bounds.minZ + 0.5;
        parts.box(0xdfe5e8, x, 1.25, z, 2.04, 2.5, 0.5);
        batch.box(lib.emissive(0xdff4ff, 0.65), x, 1.25, z + 0.22, 1.8, 2.1, 0.08, { cast: false });
        const colors = [0xe33d3d, 0x3d8fe3, 0x3dbb6a, 0xf0a93a, 0x8d53cf];
        for (let s = 0; s < 4; s++) {
          for (let k = 0; k < 9; k++) parts.cyl(colors[(s + i + (k % 3)) % 5], x - 0.76 + k * 0.19, 0.46 + s * 0.52, z + 0.32, 0.055, 0.06, 0.26, 7);
          parts.box(0xb8c2c8, x, 0.31 + s * 0.52, z + 0.32, 1.8, 0.03, 0.16);
        }
        batch.box(lib.glass(0xa9dbe6, 0.3), x, 1.25, z + 0.45, 1.84, 2.14, 0.03, { cast: false });
      }
      wallSign(lib, batch, 'ICE COLD DRINKS', { width: 6, height: 0.6, background: '#1465a3', color: '#ffffff', emissive: 0.8 }, -97.2, 2.95, b.bounds.minZ + 0.28, 0);
      // Cigarette / lottery wall behind the clerk
      parts.box(0x2f5d4c, -90.45, 1.0, 52.5, 0.3, 1.9, 4.4);
      parts.box(0x2f5d4c, -90.45, 3.3, 52.5, 0.3, 0.5, 4.4);
      for (let r = 0; r < 4; r++) for (let k = 0; k < 16; k++) parts.box([0xe8e1d1, 0xd64c3c, 0x3f74b8, 0xe7b63d][Math.floor(rnd() * 4)], -90.64, 0.5 + r * 0.4, 50.55 + k * 0.26, 0.1, 0.28, 0.18);
      // Till, sweets and a mop bucket so the counter reads as a shop
      parts.box(0x2b3138, -95.5, 1.2, 52.4, 0.5, 0.2, 0.56);
      parts.box(0x20252b, -95.3, 1.42, 52.4, 0.08, 0.24, 0.42, { rz: 0.2 });
      for (let i = 0; i < 6; i++) parts.box(SHOP_PALETTE[i], -96.0, 1.18, 53.05 + i * 0.13, 0.22, 0.14, 0.11);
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
      wallSign(lib, batch, 'HARBOR SHELL CORP.', { width: 6.4, height: 0.86, background: '#0c1218', color: '#d5fff0', glow: '#10b981', border: '#1f6f57', emissive: 0.9 }, wallX - 0.09, 3.1, 53, -Math.PI / 2);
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
      break;
    }
  }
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
  parts.box(0x6b4630, -9.4, G + 0.3, 2.9, 0.7, 0.6, 0.7);
  parts.cyl(0xc99a55, -9.4, G + 0.72, 2.9, 0.05, 0.1, 0.24);
  batch.cyl(lib.emissive(0xffc977, 1.4), -9.4, G + 0.98, 2.9, 0.14, 0.23, 0.28, 14, { cast: false });
  fixture(batch, parts, 1.5, G, 2.4, -Math.PI / 2, () => {
    parts.box(0x7a5236, 0, 1.0, -0.1, 2.2, 2.0, 0.06);
    for (const s of [-1, 1]) parts.box(0x7a5236, s * 1.1, 1.0, 0.04, 0.06, 2.0, 0.34);
    for (let l = 0; l < 5; l++) {
      parts.box(0x8f6242, 0, 0.05 + l * 0.48, 0.04, 2.2, 0.05, 0.34);
      if (l < 4) for (let k = 0; k < 11; k++) if ((k + l * 2) % 5) parts.box(SHOP_PALETTE[(k * 3 + l) % 7], -0.92 + k * 0.18, 0.22 + l * 0.48, 0.02, 0.12, 0.28 + ((k * 5) % 3) * 0.04, 0.2);
    }
  });
  pottedPlant(parts, -13.1, -3.4, 1, 0xd9764a);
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
    ctx.fillText('LOOTY BAY', w / 2, h * 0.9);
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

function buildEnterable(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, b: EnterableBuildingSpec, rnd: Rng): THREE.Group {
  const { minX, maxX, minZ, maxZ } = b.bounds;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const home = b.id === 'home_house';
  const accent = lib.flat(b.accentColor, 0.6, 0.1);

  const marble = b.id === 'bank' || b.id === 'jewelry_store' || b.id === 'art_gallery' || b.id === 'shell_office';
  const floorMat = lib.overlay(lib.surface(marble ? 'marble' : home ? 'wood' : 'tile', b.floorColor, home ? 0.8 : 0.32), 2);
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
  if (home) buildHomeFacade(lib, batch, parts, b);
  else buildStorefront(lib, batch, parts, b);

  // Roof lives in its own group so it can be lifted if a camera ever rises above it
  const roof = new THREE.Group();
  roof.name = `roof:${b.id}`;
  const rb = new GeometryBatch();
  const roofMat = lib.surface('stucco', b.roofColor, 0.95);
  const eave = home ? 1.1 : 0.6;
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
  const ceiling = new THREE.PlaneGeometry(maxX - minX, maxZ - minZ);
  ceiling.rotateX(Math.PI / 2);
  const ceilingMat = lib.material('ceiling', () => new THREE.MeshStandardMaterial({ color: 0xd9d2c4, emissive: 0xfff0d8, emissiveIntensity: 0.34, roughness: 1 }));
  rb.add(ceilingMat, ceiling, cx, h + 0.01, cz, { cast: false });
  if (home) {
    // Exposed timber beams instead of office lighting
    const beam = lib.surface('wood', 0x7a5236, 0.85);
    for (let i = 0; i < 9; i++) rb.box(beam, minX + 1.7 + i * 3.1, h - 0.13, cz, 0.26, 0.26, maxZ - minZ - 0.5, { cast: false });
  } else {
    const cool = b.id === 'corner_store' || b.id === 'pharmacy' || b.id === 'laundromat';
    const fixtureMat = lib.emissive(cool ? 0xf4f9ff : 0xffe3b0, 1.9);
    const nx = Math.round((maxX - minX) / 6.5);
    const nz = Math.round((maxZ - minZ) / 6);
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < nz; j++) {
        const fx = minX + ((i + 0.5) / nx) * (maxX - minX);
        const fz = minZ + ((j + 0.5) / nz) * (maxZ - minZ);
        rb.box(lib.flat(0xd9d2c4, 0.6), fx, h - 0.03, fz, 2.3, 0.08, 0.62, { cast: false });
        rb.box(fixtureMat, fx, h - 0.08, fz, 2.1, 0.05, 0.42, { cast: false });
      }
    }
  }
  addRooftopKit(lib, rb, b.bounds, h + 0.32, rnd, b.id === 'bank' ? 4 : 2);
  rb.build(roof);
  return roof;
}

/** Fascia, signage and entrance treatment; everything stays above head height over the doorway. */
function buildStorefront(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, b: EnterableBuildingSpec): void {
  const accent = lib.flat(b.accentColor, 0.6, 0.1);
  const stone = lib.surface('marble', 0xefe6d2, 0.55);
  const dir = b.doorFacing;
  const face = facade(b.bounds, dir);
  const yaw = DIR_YAW[dir];
  const classical = b.id === 'bank' || b.id === 'art_gallery';
  const fasciaH = b.height > 6 ? 1.7 : 1.35;
  const fasciaY = b.height - fasciaH / 2 + 0.25;
  const signW = Math.min(b.id === 'bank' ? 17 : 11, face.length - 3);
  const signH = fasciaH * 0.84;
  const sign = lib.sign(b.displaySign, { ...ENTERABLE_SIGNS[b.id], width: signW, height: signH });
  const back = lib.flat(0x2a2422, 0.6);

  // Local +Z points out of the facade
  fixture(batch, parts, face.x, 0, face.z, yaw, () => {
    batch.box(classical ? stone : b.id === 'shell_office' ? lib.flat(0x10151b, 0.25, 0.5) : accent, 0, fasciaY, 0.3, face.length + 1, fasciaH, 0.62);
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
function buildHomeFacade(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, b: EnterableBuildingSpec): void {
  const wall = lib.surface('stucco', b.wallColor, 0.94);
  const wood = lib.surface('wood', 0x7a5236, 0.85);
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
  dock_warehouse: 'N'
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
  dock_warehouse: { background: '#1d4d36', color: '#eaf7ee', border: '#c3dccb', emissive: 0.5 }
};
const BALCONIES: ReadonlySet<string> = new Set(['palm_towers', 'harbor_hotel', 'north_east_condo', 'west_apts']);

function buildDecorative(lib: MaterialLibrary, batch: GeometryBatch, b: DecorativeBuildingSpec, rnd: Rng): void {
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
        const pane = rnd() > 0.84 ? lit : glass;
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

/** Kerb cuts, bollards, ironwork and repairs that make the streets look used. Purely visual. */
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
      ctx.fillText('LOOTY BAY', w / 2, 136);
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
          for (const e of [-1, 1]) {
            const [bx, bz] = at(kerb + side * 0.55, along + e * 1.35);
            if (!isClear(bx, bz, 0.05)) continue;
            parts.cyl(0x2f3a3f, bx, 0.5, bz, 0.075, 0.085, 0.88, 12);
            parts.sphere(0x2f3a3f, bx, 0.95, bz, 0.078, 1, 0.6, 1, 12);
            parts.cyl(0xf2c23a, bx, 0.78, bz, 0.081, 0.081, 0.09, 12);
            parts.cyl(0xf4f1e8, bx, 0.64, bz, 0.082, 0.082, 0.05, 12);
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

function buildStreetProps(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, rnd: Rng, halos: number[]): void {
  const pole = lib.flat(0x3d4a4a, 0.5, 0.5);
  const lampHead = lib.emissive(0xffd08a, 2.2);

  const lamp = (x: number, z: number, dx: number, dz: number): void => {
    if (isRoad(x, z, 0.4)) return;
    batch.cyl(pole, x, 3.3, z, 0.08, 0.13, 6.6, 8);
    batch.cyl(pole, x, 0.25, z, 0.22, 0.28, 0.4, 10);
    batch.box(pole, x + dx * 1.1, 6.55, z + dz * 1.1, dx ? 2.3 : 0.09, 0.09, dz ? 2.3 : 0.09);
    batch.box(pole, x + dx * 2.2, 6.5, z + dz * 2.2, dx ? 0.9 : 0.36, 0.14, dz ? 0.9 : 0.36);
    batch.box(lampHead, x + dx * 2.2, 6.41, z + dz * 2.2, dx ? 0.74 : 0.28, 0.05, dz ? 0.74 : 0.28, { cast: false });
    halos.push(x + dx * 2.2, 6.36, z + dz * 2.2);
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
  for (const r of CITY_LAYOUT.roads) {
    const ns = r.orientation === 'NS';
    const a0 = ns ? r.minZ : r.minX;
    const a1 = ns ? r.maxZ : r.maxX;
    let flip = false;
    for (let a = a0 + 11; a < a1 - 4; a += 23) {
      flip = !flip;
      if (ns) lamp(flip ? r.minX - 0.9 : r.maxX + 0.9, a, flip ? 1 : -1, 0);
      else lamp(a, flip ? r.minZ - 0.9 : r.maxZ + 0.9, 0, flip ? 1 : -1);
    }
  }
  const ns = CITY_LAYOUT.roads.filter((r) => r.orientation === 'NS');
  const ew = CITY_LAYOUT.roads.filter((r) => r.orientation === 'EW');
  for (const v of ns) for (const e of ew) {
    signal(v.maxX + 1, e.maxZ + 1, -1, 0);
    signal(v.minX - 1, e.minZ - 1, 1, 0);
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
  for (const b of [...CITY_LAYOUT.enterableBuildings, ...CITY_LAYOUT.decorativeBuildings]) {
    if (b.bounds.minZ > BEACH_Z - 10) continue;
    const dir = 'doorFacing' in b ? b.doorFacing : DECOR_FACING[b.id] ?? 'S';
    const f = facade(b.bounds, dir);
    const v = DIR_VEC[dir];
    for (const s of [-1, 1]) {
      const o = s * Math.max(4.6, f.length * 0.32);
      planter(f.x + v.x * 1.5 + (v.x === 0 ? o : 0), f.z + v.z * 1.5 + (v.x === 0 ? 0 : o), Math.min(4.6, f.length * 0.2), v.x === 0);
    }
  }

  // Benches facing the sea along the promenade, and around the plaza
  const bench = (x: number, z: number, yaw: number): void => {
    if (!isClear(x, z, 0.4)) return;
    parts.at(x, 0, z, yaw, () => {
      for (let k = 0; k < 3; k++) parts.box(0xa9713f, 0, 0.5, -0.16 + k * 0.16, 1.9, 0.05, 0.13);
      parts.box(0xa9713f, 0, 0.82, -0.26, 1.9, 0.3, 0.05, { rx: -0.12 });
      for (const s of [-1, 1]) parts.box(0x3a4146, s * 0.75, 0.28, 0, 0.08, 0.46, 0.5);
    });
  };
  for (let x = -196; x <= 104; x += 20) bench(x, 131.6, 0);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.39;
    bench(Math.cos(a) * 12.6, -8 + Math.sin(a) * 12.6, -a - Math.PI / 2);
  }
  // Promenade bollards and a low sea wall with gaps onto the sand
  for (let x = WB.minX + 4; x < DOCK.minX - 2; x += 4) {
    parts.cyl(0xe8dcc6, x, 0.4, 133.2, 0.13, 0.16, 0.7, 10);
    parts.sphere(0xe8dcc6, x, 0.76, 133.2, 0.15, 1, 0.8, 1, 8);
  }

  // Agave, scrub, boulders and flower beds across lawns and desert lots
  for (let i = 0; i < 620; i++) {
    const x = WB.minX + 3 + rnd() * (WB.maxX - WB.minX - 6);
    const z = WB.minZ + 3 + rnd() * 285;
    const onLawn = LAWNS.some((l) => inRect(l, x, z, -0.8));
    const kind = blockKind(x, z);
    if ((kind === 'pavers' && !onLawn) || isRoad(x, z, SIDEWALK_W) || !isClear(x, z, 1)) continue;
    if (PARKING.some((p) => inRect(p, x, z, 1)) || Math.hypot(x, z + 8) < 13) continue;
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
    for (const s of [-1, 1]) parts.cyl(0xf0e4cc, nx + s * 4.5, 1.2, 152, 0.06, 0.06, 2.5, 8);
    for (let i = 0; i < 5; i++) parts.box(0xf7f1e2, nx, 1.4 + i * 0.22, 152, 9, 0.025, 0.025);
    for (let i = 0; i < 19; i++) parts.box(0xf7f1e2, nx - 4.5 + i * 0.5, 1.84, 152, 0.02, 0.9, 0.02);
    for (const s of [-1, 1]) parts.box(0x2f7fc4, nx, 0.035, 152 + s * 7, 9.4, 0.02, 0.1);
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
  const dx = Math.max(0, Math.abs(x) - 27);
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

  // Looty Bay shimmering in the distance: sea, skyline and the pier wheel
  batch.ground(lib.flat(0x2aa3ad, 0.25, 0.2), -900, 900, 262, 1000, VALLEY_Y + 0.9);
  batch.ground(lib.surface('sand', 0xf0d6a6, 1), -900, 900, 246, 264, VALLEY_Y + 1.1);
  const tones = [0xf2e8d9, 0xe9cfa9, 0xcad3de, 0xe5d3be, 0xf3b98a, 0xbfd8d6];
  for (let i = 0; i < 54; i++) {
    const x = -150 + rnd() * 300;
    const z = 176 + rnd() * 64;
    if (Math.abs(x - path(z)) < 12) continue;
    const h = 7 + Math.pow(rnd(), 2) * 27 * (1 - Math.abs(x) / 230);
    const w = 7 + rnd() * 9;
    parts.box(tones[i % 6], x, VALLEY_Y + h / 2, z, w, h, w * 0.8);
    parts.box(0x6b5a50, x, VALLEY_Y + h + 0.4, z, w + 0.6, 0.8, w * 0.8 + 0.6);
    for (let f = 0; f < Math.floor(h / 3.4); f++) parts.box(0x476c7c, x, VALLEY_Y + 2.4 + f * 3.4, z - w * 0.4 - 0.06, w * 0.8, 1.2, 0.1);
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
  for (let z = HB.minZ; z <= HB.maxZ; z += 0.62) for (const s of [-1, 1]) post(s * (HB.maxX + 0.2), z, false);
  for (const y of [0.34, 0.74]) {
    parts.box(0xf4eadb, 0, y, HB.minZ - 0.2, HB.maxX * 2, 0.07, 0.05);
    for (const s of [-1, 1]) parts.box(0xf4eadb, s * (HB.maxX + 0.2), y, 0, 0.05, 0.07, HB.maxZ * 2);
    parts.box(0xf4eadb, (HB.minX + 3.4) / 2, y, HB.maxZ + 0.2, 3.4 - HB.minX, 0.07, 0.05);
    parts.box(0xf4eadb, (HB.maxX + 12.6) / 2, y, HB.maxZ + 0.2, HB.maxX - 12.6, 0.07, 0.05);
  }
  for (let i = 0; i < 7; i++) parts.cyl(0xcdb796, -6 + Math.sin(i * 1.3) * 0.5, 0.05, 7.8 + i * 1.5, 0.52, 0.56, 0.08, 9, { ry: i });
  parts.box(0x7a5236, 3, 0.55, 16.4, 0.12, 1.1, 0.12);
  parts.box(0xc4302b, 3, 1.22, 16.4, 0.36, 0.3, 0.6);
  parts.box(0xf2b62c, 3.2, 1.4, 16.2, 0.04, 0.24, 0.12);
  parts.cyl(0x2b3138, 17.6, 0.62, 6.4, 0.42, 0.3, 0.5, 16);
  parts.sphere(0xc4302b, 17.6, 0.9, 6.4, 0.43, 1, 0.75, 1, 16);
  for (let i = 0; i < 3; i++) parts.cyl(0x2b3138, 17.6 + Math.cos(i * 2.1) * 0.26, 0.25, 6.4 + Math.sin(i * 2.1) * 0.26, 0.02, 0.02, 0.5, 6);
  for (const [x, z, s] of [[-18.5, 6, 1.1], [18.6, -8, 1.2], [-17.6, -13, 0.9], [16.4, 14, 1]] as const) saguaro(parts, x, z, s, rnd);
  for (let i = 0; i < 260; i++) {
    const a = rnd() * Math.PI * 2;
    const d = 28 + Math.pow(rnd(), 1.6) * 150;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    if (Math.abs(x) < 24 && Math.abs(z) < 20) continue;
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
  const geo = new THREE.CylinderGeometry(0.17, 0.3, PALM_H, 9, 14);
  geo.translate(0, PALM_H / 2, 0);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getY(i) / PALM_H;
    const ring = 1 + (Math.round(t * 14) % 2) * 0.13;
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
    for (const [x, z] of places) this.spots.push({ x, z, scale: 0.85 + rnd() * 0.4, yaw: rnd() * Math.PI * 2, phase: rnd() * 10 });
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

/** Double row down the coast, alternating kerbs on the avenues, clusters on lawns and sand. */
function cityPalms(rnd: Rng): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const add = (x: number, z: number, pad = 0.4): void => {
    if (isClear(x, z, pad) && !PARKING.some((p) => inRect(p, x, z))) out.push([x, z]);
  };
  for (let x = WB.minX + 6; x <= WB.maxX - 6; x += 13) {
    add(x, 121.6);
    add(x + 6.5, 104.6);
  }
  for (const r of CITY_LAYOUT.roads) {
    if (r.id === 'coastal_blvd') continue;
    const ns = r.orientation === 'NS';
    const end = ns ? 100 : r.maxX;
    let flip = r.id.length % 2 === 0;
    for (let a = (ns ? r.minZ : r.minX) + 22; a < end; a += 25) {
      flip = !flip;
      const across = flip ? (ns ? r.minX : r.minZ) - 1.7 : (ns ? r.maxX : r.maxZ) + 1.7;
      add(ns ? across : a, ns ? a : across);
    }
  }
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    add(Math.cos(a) * 15.5, -8 + Math.sin(a) * 13.5);
  }
  for (let i = 0; i < 22; i++) {
    const x = -196 + i * 13.6 + rnd() * 5;
    if (Math.abs(x) > 12 && x < DOCK.minX - 4) add(x, 137 + rnd() * 9);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Ocean                                                               */
/* ------------------------------------------------------------------ */

interface Ocean {
  mesh: THREE.Mesh;
  swash: THREE.Mesh;
  /** Shared by the open water and the swash so surf and wet sand stay in step. */
  time: { value: number };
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
      uZenith: { value: new THREE.Color(0x4a98cf) }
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
      uniform vec3 uSun, uShallow, uMid, uDeep, uHorizon, uZenith;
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

        vec3 R = reflect(-V, N);
        R.y = abs(R.y);
        vec3 sky = mix(uHorizon, uZenith, smoothstep(0.02, 0.6, R.y));
        float toSun = max(dot(R, uSun), 0.0);
        sky += vec3(1.0, 0.62, 0.28) * pow(toSun, 9.0) * 0.55;
        vec3 col = mix(body, sky, fres);

        // Golden sun path: a soft sheet of light with hard, twinkling glints riding on it
        float glint = pow(toSun, 420.0) * 26.0 + pow(toSun, 60.0) * 0.9;
        float twinkle = noise(p * 3.1 + vec2(uTime * 2.3, -uTime * 1.7));
        glint *= mix(1.0, smoothstep(0.45, 0.85, twinkle) * 2.4, clamp(1.0 - dist * 0.004, 0.25, 0.8));
        col += vec3(1.0, 0.76, 0.42) * glint * (0.25 + fres);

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
        col = mix(col, vec3(0.98, 0.94, 0.88), foam * 0.88);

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
      uSun: { value: sunDir.clone() }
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
      uniform vec3 uSun;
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
        vec3 sheen = mix(vec3(0.9, 0.62, 0.36), vec3(0.3, 0.52, 0.72), smoothstep(0.02, 0.6, R.y));
        sheen += vec3(1.0, 0.74, 0.4) * (pow(max(dot(R, uSun), 0.0), 220.0) * 7.0 + pow(max(dot(R, uSun), 0.0), 18.0) * 0.4);
        vec3 col = mix(vec3(0.2, 0.115, 0.05), vec3(0.16, 0.42, 0.42), film * 0.75);
        float gloss = clamp(fres * (0.55 + 0.45 * film), 0.0, 0.85);
        col = mix(col, sheen, gloss);
        float alpha = max(damp * 0.5, film * 0.62);
        alpha = max(alpha, damp * gloss);
        col = mix(col, vec3(0.98, 0.95, 0.9), foam);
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
  return { mesh, swash, time };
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
            lp.cyl(i % 3 ? 0xa85a18 : 0x7a3410, x, 0.3, z, 0.075, 0.08, 0.32, 14);
            lp.cyl(0xa85a18, x, 0.52, z, 0.028, 0.05, 0.12, 10);
            lp.cyl(0xd9b04c, x, 0.6, z, 0.034, 0.034, 0.06, 10);
            for (const s of [-1, 1]) lp.box(0xf4ead0, x + s * 0.078, 0.29, z, 0.008, 0.14, 0.09);
          }
        } else for (let i = 0; i < 12; i++) {
          const layer = Math.floor(i / 6);
          lp.box([0xc4302b, 0xf4ede0, 0x24509a][i % 3], -0.18 + (i % 2) * 0.36, 0.13 + layer * 0.14, -0.42 + Math.floor((i % 6) / 2) * 0.42, 0.32, 0.13, 0.38);
          lp.box(0xe0b04a, -0.18 + (i % 2) * 0.36, 0.198 + layer * 0.14, -0.42 + Math.floor((i % 6) / 2) * 0.42, 0.32, 0.008, 0.06);
        }
        visual.markerY = 1.15;
      }
      strips.build(group);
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
      const face = lib.sign('LOOTY BAY ↓', { width: 3.36, height: 1.16, background: '#0b6b4a', color: '#ffffff', border: '#eafff5', emissive: 0.6 });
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
      group.position.y = WALK_Y;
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
      const glyph = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.1), lib.glyph('$+', '#ffe08a', '#ffae1f'));
      glyph.position.set(0, 4.1, 0.2);
      group.add(glyph);
      visual.markerY = 3.4;
      visual.update = (_s, t) => {
        glyph.position.y = 4.1 + Math.sin(t * 1.7) * 0.12;
        glyph.rotation.y = Math.sin(t * 0.8) * 0.7;
      };
      break;
    }
    case 'launder_fast': {
      // Counting machine and a basket of very clean notes
      const pb = new PartBuilder();
      pb.box(0x1d2a33, -0.2, 0.13, 0, 0.5, 0.26, 0.42);
      pb.box(0x2c3d49, -0.2, 0.3, -0.06, 0.44, 0.1, 0.26, { rx: 0.5 });
      pb.cyl(0xf4f8fa, 0.72, 0.16, 0, 0.36, 0.28, 0.32, 22);
      for (let i = 0; i < 14; i++) pb.sphere(0xffffff, 0.72 + Math.cos(i * 1.9) * 0.24, 0.33 + (i % 3) * 0.035, Math.sin(i * 1.9) * 0.24, 0.07 + (i % 4) * 0.012, 1, 1, 1, 8);
      group.add(pb.mesh(lib.painted(0.4, 0.25)));
      const bills = new GeometryBatch();
      for (let i = 0; i < 3; i++) bills.box(lib.cash(), -0.2, 0.33 + i * 0.03, 0.1, 0.3, 0.028, 0.15, { keepUv: true });
      for (let i = 0; i < 6; i++) bills.box(lib.cash(), 0.72 + Math.cos(i * 1.1) * 0.16, 0.42, Math.sin(i * 1.1) * 0.16, 0.24, 0.02, 0.12, { keepUv: true, ry: i, rz: 0.5 });
      bills.build(group);
      const read = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.08), lib.emissive(0x37ffb0, 2.4));
      read.position.set(-0.2, 0.17, 0.212);
      group.add(read);
      const glyph = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), lib.glyph('洗', '#c8fbff', '#12dcff'));
      group.add(glyph);
      visual.markerY = 1.9;
      visual.update = (s, t) => {
        glyph.position.set(0, 1.55 + Math.sin(t * 1.8) * 0.07, 0);
        glyph.rotation.y = Math.sin(t * 0.9) * 0.8;
        glyph.scale.setScalar(s.status === 'active' || s.progress > 0 ? 1.15 + Math.sin(t * 14) * 0.06 : 1);
      };
      break;
    }
    case 'launder_risky': {
      // Executive desk: twin monitors, wire-transfer terminal and an open briefcase. Visitors sit to the west.
      group.rotation.y = -Math.PI / 2;
      const pb = new PartBuilder();
      for (const s of [-1, 1]) {
        pb.box(0x11161c, s * 0.42 - 0.6, 0.42, -0.34, 0.78, 0.46, 0.03, { ry: -s * 0.16 });
        pb.box(0x59646f, s * 0.42 - 0.6, 0.12, -0.38, 0.06, 0.2, 0.05);
      }
      pb.box(0x59646f, -0.6, 0.01, -0.36, 0.9, 0.02, 0.24);
      pb.box(0x1b2129, 0.95, 0.07, 0.1, 0.72, 0.14, 0.5);
      pb.box(0x1b2129, 0.95, 0.3, -0.24, 0.72, 0.42, 0.05, { rx: -0.35 });
      pb.box(0xc9a24a, 0.95, 0.07, 0.36, 0.14, 0.05, 0.02);
      group.add(pb.mesh(lib.painted(0.35, 0.4)));
      const bills = new GeometryBatch();
      for (let i = 0; i < 8; i++) bills.box(lib.cash(), 0.71 + (i % 4) * 0.16, 0.16, -0.0 + Math.floor(i / 4) * 0.2, 0.14, 0.05, 0.18, { keepUv: true });
      bills.build(group);
      const chart = lib.canvas('shell-terminal', 384, 224, (ctx, w, h) => {
        ctx.fillStyle = '#041510';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#2affa8';
        ctx.lineWidth = 5;
        ctx.beginPath();
        [150, 140, 152, 118, 124, 88, 96, 52, 40].forEach((y, i) => (i ? ctx.lineTo(20 + i * 43, y) : ctx.moveTo(20, y)));
        ctx.stroke();
        ctx.fillStyle = '#c8ffe8';
        ctx.font = '800 28px "Hiragino Sans", sans-serif';
        ctx.fillText('送金処理  5%', 22, 200);
      }, 1.3);
      for (const s of [-1, 1]) {
        // Screens face the director; their backs glow toward the visitor
        const m = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.4), chart);
        m.position.set(s * 0.42 - 0.6, 0.42, -0.322);
        m.rotation.y = -s * 0.16;
        group.add(m);
      }
      const glyph = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), lib.glyph('洗', '#c9ffe6', '#10b981'));
      group.add(glyph);
      visual.markerY = 1.9;
      visual.update = (s, t) => {
        glyph.position.set(0, 1.55 + Math.sin(t * 1.8) * 0.07, 0);
        glyph.rotation.y = Math.sin(t * 0.9) * 0.8;
        glyph.scale.setScalar(s.status === 'active' || s.progress > 0 ? 1.15 + Math.sin(t * 14) * 0.06 : 1);
      };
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
      pb.box(0x23272e, 0, 0.02, 0.12, 0.78, 0.04, 0.5);
      pb.box(0x14171c, 0, 0.043, 0.08, 0.66, 0.01, 0.26);
      pb.box(0x3a4048, 0, 0.043, 0.29, 0.2, 0.01, 0.12);
      pb.box(0x23272e, 0, 0.31, -0.2, 0.78, 0.54, 0.03, { rx: -0.22 });
      pb.box(0x4a525c, 0.75, 0.05, 0.1, 0.14, 0.05, 0.2);
      group.add(pb.mesh(lib.painted(0.4, 0.4)));
      const screen = lib.canvas('black-market', 512, 336, (ctx, w, h) => {
        ctx.fillStyle = '#03140c';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#46ff9c';
        ctx.font = '700 30px Menlo, monospace';
        ctx.fillText('LENNY://BLACKMARKET', 24, 46);
        ctx.font = '20px Menlo, monospace';
        ['> suppressor ....... $1,500', '> lockpick ......... $900', '> mini_drill ....... $2,800', '> smg .............. $4,800', '> smoke_x2 ......... $1,100', '', '[ E ] CONNECT _'].forEach((l, i) => ctx.fillText(l, 24, 96 + i * 32));
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1);
      }, 1.3);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.47), screen);
      m.position.set(0, 0.315, -0.181);
      m.rotation.x = -0.22;
      group.add(m);
      visual.markerY = 1.15;
      break;
    }
    case 'fence': {
      group.position.y = WALK_Y;
      group.rotation.y = -0.12;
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
      const dollar = new THREE.Group();
      dollar.position.set(-0.6, 4.1, 0);
      const mat = lib.glyph('$', '#7dffb6', '#22ff88');
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6), mat);
      dollar.add(plane);
      group.add(dollar);
      visual.markerY = 3;
      visual.update = (_s, t) => {
        dollar.rotation.y = Math.sin(t * 0.8) * 1.1 - Math.PI / 2;
        dollar.position.y = 4.1 + Math.sin(t * 1.7) * 0.16;
      };
      break;
    }
    case 'extract_gate': {
      group.position.y = ROAD_Y;
      // Local +Z faces back into the city; the west gate straddles an east-west boulevard
      if (Math.abs(spec.pos.x) > Math.abs(spec.pos.z)) group.rotation.y = spec.pos.x < 0 ? Math.PI / 2 : -Math.PI / 2;
      const pb = new PartBuilder();
      const W = 9.4;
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
    add(buildSmg(), metal, 0.62, 0.55, 2.0, side, (p) => p.ownedWeapons.includes('smg'));
    add(buildPistol(), metal, -1.0, 0.6, 2.1, side, (p) => p.ownedWeapons.includes('pistol'));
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
/* World assembly                                                      */
/* ------------------------------------------------------------------ */

const ROBBABLE: ReadonlySet<HeistNodeType> = new Set([
  'goods_shelf', 'register_valuables', 'jewelry_case', 'art_piece', 'safe', 'vault_door', 'back_door', 'gold_stack', 'bullion_case', 'breaker_box'
]);
const SEALED_IN_VAULT: ReadonlySet<HeistNodeType> = new Set(['gold_stack', 'bullion_case']);
const MARKER_COUNT = 3;
const INTERIOR_LIGHTS = 4;

/** Owns both maps; exactly one of `homeGroup` / `cityGroup` is visible at a time. */
export class CityVisuals {
  readonly root = new THREE.Group();
  readonly homeGroup = new THREE.Group();
  readonly cityGroup = new THREE.Group();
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
  private readonly interiorLights: THREE.PointLight[] = [];
  private readonly markers: Array<{ group: THREE.Group; arrow: THREE.Mesh; ring: THREE.Mesh }> = [];
  private readonly markerMat: THREE.MeshBasicMaterial;
  private lastNodeTime = 0;

  constructor(lib: MaterialLibrary, sunDir: THREE.Vector3) {
    this.root.name = 'world';
    this.homeGroup.name = 'home';
    this.cityGroup.name = 'looty-bay';
    this.root.add(this.homeGroup, this.cityGroup);

    this.rack = this.buildHome(lib);
    this.homePalms = new PalmGrove(lib, createRng(77), [[-17, 9.5], [-12.4, 14.6], [17.4, 2.2], [-19, -6], [19.4, 15.6]]);
    this.homeGroup.add(this.homePalms.group);

    const rnd = createRng(1987);
    const batch = new GeometryBatch();
    const parts = new PartBuilder();
    buildGround(lib, batch);
    buildRoadMarkings(lib, batch);
    buildPlaza(lib, batch);
    for (const b of CITY_LAYOUT.enterableBuildings) this.addBuilding(lib, batch, parts, b, rnd, 'city');
    for (const b of CITY_LAYOUT.decorativeBuildings) buildDecorative(lib, batch, b, rnd);
    const halos: number[] = [];
    buildStreetProps(lib, batch, parts, rnd, halos);
    buildStreetDetail(lib, batch, parts, createRng(616));
    buildDesert(lib, batch, parts, rnd);
    this.wheel = buildBeach(lib, batch, parts, rnd, halos);
    batch.build(this.cityGroup, CELL);
    parts.buildInto(this.cityGroup, lib.painted(0.8, 0.02), CELL);
    this.cityGroup.add(this.wheel);

    this.palms = new PalmGrove(lib, rnd, cityPalms(rnd));
    this.drums = new WasherDrums(lib, CITY_LAYOUT.enterableBuildings.flatMap((b) => b.interiorProps));
    this.ocean = createOcean(lib, sunDir);
    this.cityGroup.add(this.palms.group, this.drums.mesh, this.ocean.mesh, this.ocean.swash, createHalos(lib, halos));

    const glassRnd = createRng(4711);
    for (const b of CITY_LAYOUT.enterableBuildings) for (const w of b.walls) {
      if (!w.isGlass || !w.glassId) continue;
      const pane = createGlassPane(lib, b, w, glassRnd);
      this.glassPanes.set(w.glassId, pane);
      this.cityGroup.add(pane.intact, pane.broken);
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

    for (const [layout, group] of [[HOME_LAYOUT, this.homeGroup], [CITY_LAYOUT, this.cityGroup]] as const) {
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

  private addBuilding(lib: MaterialLibrary, batch: GeometryBatch, parts: PartBuilder, spec: EnterableBuildingSpec, rnd: Rng, map: MapId): void {
    const group = buildEnterable(lib, batch, parts, spec, rnd);
    this.roofs.push({ map, spec, group });
    (map === 'home' ? this.homeGroup : this.cityGroup).add(group);
  }

  private buildHome(lib: MaterialLibrary): GearRack | null {
    const rnd = createRng(420);
    const batch = new GeometryBatch();
    const parts = new PartBuilder();
    buildHomeGrounds(lib, batch, parts, rnd);
    let rack: GearRack | null = null;
    for (const b of HOME_LAYOUT.enterableBuildings) {
      this.addBuilding(lib, batch, parts, b, rnd, 'home');
      const prop = b.interiorProps.find((p) => p.kind === 'weapon_rack');
      if (prop) rack = new GearRack(lib, prop);
    }
    batch.build(this.homeGroup);
    parts.buildInto(this.homeGroup, lib.painted(0.8, 0.02));
    if (rack) this.homeGroup.add(rack.group);
    return rack;
  }

  setMap(map: MapId): void {
    if (map === this.map) return;
    this.map = map;
    this.homeGroup.visible = map === 'home';
    this.cityGroup.visible = map === 'city';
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
    } else this.homePalms.update(t);

    const byDistance = LIGHT_ANCHORS[map].map((a) => ({ a, d: Math.hypot(a.x - focus.x, a.z - focus.z) })).sort((p, q) => p.d - q.d);
    this.interiorLights.forEach((l, i) => {
      const hit = byDistance[i];
      l.intensity = hit ? hit.a.power * clamp01((62 - hit.d) / 18) : 0;
      if (!hit) return;
      l.position.set(hit.a.x, hit.a.y, hit.a.z);
      l.color.setHex(hit.a.color);
    });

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
    disposeObject(this.root);
    this.root.clear();
  }
}

export function createCity(lib: MaterialLibrary, sunDir: THREE.Vector3): CityVisuals {
  return new CityVisuals(lib, sunDir);
}
