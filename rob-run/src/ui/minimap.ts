import { CASINO_LAYOUT, CITY_LAYOUT, HOME_BARRICADE_SPEC, HOME_LAYOUT } from '../world/cityLayout';
import type { EnterableBuildingId, GameSnapshot, HeistNodeState, HeistNodeType, MapId, Vec2, VehicleState } from '../types/contracts';

const SIZE = 204;
const CENTER = SIZE / 2;
const RADIUS = CENTER - 3;
/** World metres from centre to rim on foot and at full driving speed. */
const RANGE_FOOT = 115;
const RANGE_CAR = 135;
/** Safehouse floorplan zoom. */
const RANGE_HOME = 17.5;
/** Pulled back during a raid so the street the raiders come from is on the dial. */
const RANGE_RAID = 25;
const RANGE_CASINO = 23;

/** Static city raster: world area and resolution. */
const MAP = { minX: -360, maxX: 360, minZ: -330, maxZ: 320, ppm: 2 } as const;
const BEACH_Z = 134;
const SHORE_Z = 175;

/** Building the player picked from the target bar; its bearing stays on the dial until it is cleared. */
export const pinnedBuilding: { id: EnterableBuildingId | null } = { id: null };

/** Short enough to sit on a footprint at dial scale. */
export const MAP_LABEL: Partial<Record<EnterableBuildingId, string>> = {
  corner_store: 'コンビニ', pharmacy: '薬局', pawn_shop: '質屋', laundromat: 'ランドリー', jewelry_store: '宝石店',
  art_gallery: '美術館', shell_office: 'ハーバー社', bank: '中央銀行'
};
const PIN = '#3fe6ff';
const PIN_INK = '#02222b';

const TIER_COLORS: Record<0 | 1 | 2 | 3, string> = { 0: '#f5a524', 1: '#38c98b', 2: '#e7bd4f', 3: '#f27b50' };
const LOOT_TYPES: ReadonlySet<HeistNodeType> = new Set(['goods_shelf', 'register_valuables', 'jewelry_case', 'art_piece', 'safe', 'vault_door', 'gold_stack', 'bullion_case']);

type Goal = 'fence' | 'casino' | 'gate';
const GOALS: Partial<Record<HeistNodeType, { goal: Goal; label: string; fill: string; ink: string }>> = {
  fence: { goal: 'fence', label: '$', fill: '#3fd67f', ink: '#04200f' },
  fence_premium: { goal: 'fence', label: '$+', fill: '#ffc24a', ink: '#241600' },
  enter_casino: { goal: 'casino', label: 'カジノ', fill: '#ff5fa8', ink: '#2a0315' },
  extract_gate: { goal: 'gate', label: 'HOME', fill: '#ffffff', ink: '#10131b' }
};

interface Marker {
  /** Eased polar position on the dial. */
  angle: number;
  radius: number;
  alive: boolean;
}

const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** North-up radar: a player-centred city dial with rim arrows, or the safehouse floorplan. */
export class Minimap {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly map: HTMLCanvasElement;
  private dpr = 0;
  private range = RANGE_FOOT;
  private lastTime = 0;
  private currentMap: MapId | null = null;
  private readonly markers: Record<Goal, Marker> = {
    fence: { angle: 0, radius: 0, alive: false },
    casino: { angle: 0, radius: 0, alive: false },
    gate: { angle: 0, radius: 0, alive: false }
  };

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'rr-minimap-canvas';
    this.canvas.setAttribute('role', 'img');
    this.canvas.setAttribute('aria-label', '周辺マップ（北が上）');
    this.canvas.style.width = `${SIZE}px`;
    this.canvas.style.height = `${SIZE}px`;
    this.ctx = this.canvas.getContext('2d');
    this.map = this.renderStaticMap();
  }

  private renderStaticMap(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = (MAP.maxX - MAP.minX) * MAP.ppm;
    c.height = (MAP.maxZ - MAP.minZ) * MAP.ppm;
    const g = c.getContext('2d');
    if (!g) return c;
    g.scale(MAP.ppm, MAP.ppm);
    g.translate(-MAP.minX, -MAP.minZ);
    const rect = (fill: string, minX: number, minZ: number, maxX: number, maxZ: number): void => {
      g.fillStyle = fill;
      g.fillRect(minX, minZ, maxX - minX, maxZ - minZ);
    };
    const { worldBounds: wb } = CITY_LAYOUT;
    rect('#2a2521', MAP.minX, MAP.minZ, MAP.maxX, MAP.maxZ);
    rect('#292c35', wb.minX, wb.minZ, wb.maxX, BEACH_Z);
    rect('#8d7448', MAP.minX, BEACH_Z, MAP.maxX, SHORE_Z);
    rect('#c2a46a', MAP.minX, SHORE_Z - 4, MAP.maxX, SHORE_Z);
    rect('#12606e', MAP.minX, SHORE_Z, MAP.maxX, MAP.maxZ);
    g.strokeStyle = 'rgba(140,235,235,0.28)';
    g.lineWidth = 1.2;
    for (let z = SHORE_Z + 9; z < MAP.maxZ; z += 14) {
      g.beginPath();
      for (let x = MAP.minX; x <= MAP.maxX; x += 5) g.lineTo(x, z + Math.sin(x * 0.18 + z) * 1.8);
      g.stroke();
    }
    // Desert highways beyond the return gates
    rect('#5c626f', -7, MAP.minZ, 7, wb.minZ);
    rect('#5c626f', MAP.minX, 13, wb.minX, 27);

    for (const r of CITY_LAYOUT.roads) rect('#747b89', r.minX - 0.8, r.minZ - 0.8, r.maxX + 0.8, r.maxZ + 0.8);
    for (const r of CITY_LAYOUT.roads) rect('#5c626f', r.minX, r.minZ, r.maxX, r.maxZ);
    g.setLineDash([4, 4]);
    g.strokeStyle = 'rgba(255,206,92,0.55)';
    g.lineWidth = 1;
    for (const r of CITY_LAYOUT.roads) {
      g.beginPath();
      if (r.orientation === 'NS') {
        g.moveTo((r.minX + r.maxX) / 2, r.minZ);
        g.lineTo((r.minX + r.maxX) / 2, r.maxZ);
      } else {
        g.moveTo(r.minX, (r.minZ + r.maxZ) / 2);
        g.lineTo(r.maxX, (r.minZ + r.maxZ) / 2);
      }
      g.stroke();
    }
    g.setLineDash([]);

    for (const b of CITY_LAYOUT.decorativeBuildings) {
      const { minX, minZ, maxX, maxZ } = b.bounds;
      rect(b.isCasinoFacade ? '#7d5a1c' : b.isPolicePrecinct ? '#27407e' : '#40444f', minX, minZ, maxX, maxZ);
      g.strokeStyle = b.isCasinoFacade ? '#ffd06a' : b.isPolicePrecinct ? '#6d95ff' : '#565b68';
      g.lineWidth = 0.8;
      g.strokeRect(minX, minZ, maxX - minX, maxZ - minZ);
    }
    for (const b of CITY_LAYOUT.enterableBuildings) {
      const { minX, minZ, maxX, maxZ } = b.bounds;
      const color = TIER_COLORS[b.tier];
      g.globalAlpha = 0.36;
      rect(color, minX, minZ, maxX, maxZ);
      g.globalAlpha = 1;
      g.strokeStyle = color;
      g.lineWidth = 1.2;
      for (const w of b.walls) {
        g.beginPath();
        g.moveTo(w.x1, w.z1);
        g.lineTo(w.x2, w.z2);
        g.stroke();
      }
    }
    return c;
  }

  draw(s: GameSnapshot): void {
    const g = this.ctx;
    if (!g) return;
    const dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
    if (dpr !== this.dpr) {
      this.dpr = dpr;
      this.canvas.width = Math.round(SIZE * dpr);
      this.canvas.height = Math.round(SIZE * dpr);
    }
    const t = performance.now() / 1000;
    const dt = Math.min(0.1, t - this.lastTime);
    this.lastTime = t;
    if (s.currentMap !== this.currentMap) {
      this.currentMap = s.currentMap;
      this.range = s.currentMap === 'home' ? RANGE_HOME : s.currentMap === 'casino' ? RANGE_CASINO : RANGE_FOOT;
      for (const m of Object.values(this.markers)) m.alive = false;
    }

    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, SIZE, SIZE);
    g.save();
    g.beginPath();
    g.arc(CENTER, CENTER, RADIUS, 0, Math.PI * 2);
    g.clip();
    g.fillStyle = '#1b1d24';
    g.fillRect(0, 0, SIZE, SIZE);
    if (s.currentMap === 'home') this.drawHome(g, s, t, dt);
    else if (s.currentMap === 'casino') this.drawCasino(g, s, t);
    else this.drawCity(g, s, t, dt);

    const throb = 0.5 + 0.5 * Math.sin(t * 9);
    g.beginPath();
    g.arc(CENTER, CENTER, RADIUS, 0, Math.PI * 2);
    g.lineWidth = 2;
    g.strokeStyle = s.player.wantedLevel > 0 ? `rgba(255,77,94,${0.55 + throb * 0.45})` : 'rgba(255,255,255,0.3)';
    g.stroke();
  }

  /* ----------------------------- safehouse ---------------------------- */

  /** Zoomed floorplan. The view stays on the house and only leans when the player strays outside. */
  private drawHome(g: CanvasRenderingContext2D, s: GameSnapshot, t: number, dt: number): void {
    const p = s.player;
    const car = s.vehicles.find((v) => v.kind === 'getaway');
    const me = p.inVehicleId && car ? car.pos : p.pos;
    const house = HOME_LAYOUT.enterableBuildings[0];
    const mid = { x: (house.bounds.minX + house.bounds.maxX) / 2, z: (house.bounds.minZ + house.bounds.maxZ) / 2 + 1.5 };
    const away = Math.hypot(me.x - mid.x, me.z - mid.z);
    const lean = Math.max(0, away - 13) / Math.max(1, away);
    const eye = { x: mid.x + (me.x - mid.x) * lean, z: mid.z + (me.z - mid.z) * lean };
    this.range += ((s.raid.active ? RANGE_RAID : RANGE_HOME) - this.range) * (1 - Math.exp(-4 * dt));
    const scale = RADIUS / this.range;
    const px = (v: Vec2): [number, number] => [CENTER + (v.x - eye.x) * scale, CENTER + (v.z - eye.z) * scale];
    const box = (fill: string, minX: number, minZ: number, maxX: number, maxZ: number): void => {
      const [x, y] = px({ x: minX, z: minZ });
      g.fillStyle = fill;
      g.fillRect(x, y, (maxX - minX) * scale, (maxZ - minZ) * scale);
    };

    g.fillStyle = '#4b3d2b';
    g.fillRect(0, 0, SIZE, SIZE);
    box('#6d6a66', 4, 4, 12, 14);
    box('#3d4048', 4, 14, 12, 40);
    const b = house.bounds;
    box('#6a4c34', b.minX, b.minZ, 2, b.maxZ);
    box('#565a62', 2, b.minZ, b.maxX, b.maxZ);
    for (const prop of house.interiorProps) {
      if (prop.kind === 'corkboard') continue;
      const { pos: c, size } = prop;
      box(prop.kind === 'rug' ? 'rgba(178,74,54,0.6)' : 'rgba(255,240,214,0.32)', c.x - size.x / 2, c.z - size.z / 2, c.x + size.x / 2, c.z + size.z / 2);
    }
    g.strokeStyle = '#ffe2b4';
    g.lineCap = 'square';
    g.lineWidth = 3;
    for (const w of house.walls) {
      g.beginPath();
      g.moveTo(...px({ x: w.x1, z: w.z1 }));
      g.lineTo(...px({ x: w.x2, z: w.z2 }));
      g.stroke();
    }
    g.lineCap = 'butt';
    if (car && car.id !== p.inVehicleId) this.carIcon(g, px(car.pos), car, 1.9);

    const { raid } = s;
    if (raid.barricadeTier > 0) {
      // Fence line: timber or steel while it stands, reddening as it fails, a dashed ghost once down
      const hp = raid.barricadeMaxHp > 0 ? Math.max(0, raid.barricadeHp / raid.barricadeMaxHp) : 0;
      const z = (HOME_BARRICADE_SPEC.minZ + HOME_BARRICADE_SPEC.maxZ) / 2;
      g.beginPath();
      g.moveTo(...px({ x: HOME_BARRICADE_SPEC.minX, z }));
      g.lineTo(...px({ x: HOME_BARRICADE_SPEC.maxX, z }));
      g.lineWidth = hp > 0 ? 5 : 2;
      g.setLineDash(hp > 0 ? [] : [3, 4]);
      g.strokeStyle = hp <= 0 ? 'rgba(255,77,94,0.7)' : hp < 0.35 ? '#ff5a4d' : raid.barricadeTier === 2 ? '#b9c8d6' : '#d49a55';
      g.stroke();
      g.setLineDash([]);
    }
    for (const n of s.npcs) {
      if (n.role !== 'raider' || !n.alive) continue;
      const [x, y] = px(n.pos);
      const d = Math.hypot(x - CENTER, y - CENTER) || 1;
      const k = Math.min(1, (RADIUS - 6) / d);
      const cx = CENTER + (x - CENTER) * k;
      const cy = CENTER + (y - CENTER) * k;
      const pulse = 0.5 + 0.5 * Math.sin(t * 8 + n.variant);
      g.beginPath();
      g.arc(cx, cy, 4.5 + pulse * 3.5, 0, Math.PI * 2);
      g.fillStyle = `rgba(255,48,64,${0.38 - pulse * 0.22})`;
      g.fill();
      g.beginPath();
      g.arc(cx, cy, 3.6, 0, Math.PI * 2);
      g.fillStyle = '#ff3b4e';
      g.fill();
      g.lineWidth = 1.2;
      g.strokeStyle = '#ffffff';
      g.stroke();
    }
    if (raid.hasTurret) {
      const [x, y] = px({ x: 0, z: HOME_BARRICADE_SPEC.minZ });
      if (raid.turretTargetPos) {
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(...px(raid.turretTargetPos));
        g.lineWidth = 1.2;
        g.strokeStyle = 'rgba(255,70,60,0.8)';
        g.stroke();
      }
      g.beginPath();
      for (let i = 0; i < 3; i++) g.lineTo(x + Math.sin((i * Math.PI * 2) / 3) * 5.5, y - Math.cos((i * Math.PI * 2) / 3) * 5.5);
      g.closePath();
      g.fillStyle = '#8dffb5';
      g.fill();
      g.lineWidth = 1.2;
      g.strokeStyle = 'rgba(8,10,16,0.9)';
      g.stroke();
    }
    g.restore();

    const spots: Partial<Record<HeistNodeType, [string, string, string]>> = {
      laptop: ['PC', '#7dffb9', '#04200f'],
      garage_bench: ['整備', '#6fd6ff', '#03202a'],
      depart_city: ['街へ', '#ffb52e', '#241600'],
      home_to_casino: ['カジノ', '#ff5fa8', '#2a0315'],
      ...(p.hasHomeSafe ? { home_safe: ['金庫', '#ffe07a', '#241600'] as [string, string, string] } : {})
    };
    // Mid-raid the dial belongs to the fight
    if (raid.active) {
      const yawNow = p.inVehicleId && car ? car.yaw : p.yaw;
      this.playerArrow(g, ...px(me), yawNow, p.isMasked);
      return;
    }
    for (const n of s.nodes) {
      const look = spots[n.type];
      if (!look) continue;
      const [x, y] = px(n.pos);
      const d = Math.hypot(x - CENTER, y - CENTER) || 1;
      const k = Math.min(1, (RADIUS - 15) / d);
      const bob = n.type === 'depart_city' ? Math.sin(t * 4) * 1.5 : 0;
      this.badge(g, CENTER + (x - CENTER) * k, CENTER + (y - CENTER) * k + bob, look[0], look[1], look[2]);
    }
    if (car && car.id !== p.inVehicleId) {
      const [x, y] = px(car.pos);
      this.caption(g, '車', x + 15, y);
    }
    const yaw = p.inVehicleId && car ? car.yaw : p.yaw;
    this.playerArrow(g, ...px(me), yaw, p.isMasked);
  }

  /* ------------------------------- casino ----------------------------- */

  /** Gaming floor plan, fixed on the hall. */
  private drawCasino(g: CanvasRenderingContext2D, s: GameSnapshot, t: number): void {
    const hall = CASINO_LAYOUT.enterableBuildings[0];
    const mid = { x: (hall.bounds.minX + hall.bounds.maxX) / 2, z: (hall.bounds.minZ + hall.bounds.maxZ) / 2 };
    const scale = RADIUS / RANGE_CASINO;
    const px = (v: Vec2): [number, number] => [CENTER + (v.x - mid.x) * scale, CENTER + (v.z - mid.z) * scale];
    const box = (fill: string, x: number, z: number, w: number, d: number): void => {
      const [a, b] = px({ x: x - w / 2, z: z - d / 2 });
      g.fillStyle = fill;
      g.fillRect(a, b, w * scale, d * scale);
    };
    g.fillStyle = '#1a0d14';
    g.fillRect(0, 0, SIZE, SIZE);
    const { minX, maxX, minZ, maxZ } = hall.bounds;
    box('#5c1424', mid.x, mid.z, maxX - minX, maxZ - minZ);
    box('rgba(224,176,74,0.28)', mid.x, mid.z + 3, 5, maxZ - minZ - 6);
    const tones: Partial<Record<(typeof hall.interiorProps)[number]['kind'], string>> = { slot_bank: '#ff5fa8', juggler_bank: '#ff3b4e', bj_table: '#1f8a55', roulette_table: '#1f8a55', bar_counter: '#c08a3e' };
    for (const prop of hall.interiorProps) box(tones[prop.kind] ?? 'rgba(255,236,196,0.55)', prop.pos.x, prop.pos.z, prop.size.x, prop.size.z);
    g.strokeStyle = '#ffd06a';
    g.lineWidth = 3;
    g.lineCap = 'square';
    for (const w of hall.walls) {
      g.beginPath();
      g.moveTo(...px({ x: w.x1, z: w.z1 }));
      g.lineTo(...px({ x: w.x2, z: w.z2 }));
      g.stroke();
    }
    g.lineCap = 'butt';
    g.restore();

    const spots: Partial<Record<HeistNodeType, [string, string, string]>> = {
      casino_juggler: ['ジャグラー', '#ff6a78', '#2a0308'],
      casino_slots: ['スロット', '#ff8cc2', '#2a0315'],
      casino_blackjack: ['BJ', '#58e0a0', '#04200f'],
      casino_roulette: ['ルーレット', '#58e0a0', '#04200f'],
      exit_casino_city: ['街へ', '#ffb52e', '#241600'],
      exit_casino_home: ['家へ', '#ffffff', '#10131b']
    };
    for (const n of s.nodes) {
      const look = spots[n.type];
      if (!look) continue;
      const [x, y] = px(n.pos);
      // The two exits stand side by side; spread their labels
      const nudge = n.type === 'exit_casino_city' || n.type === 'exit_casino_home' ? Math.sign(n.pos.x) * 10 : 0;
      this.badge(g, x + nudge, y + (nudge ? Math.sin(t * 4) * 1.2 : 0), look[0], look[1], look[2], 0.85);
    }
    this.playerArrow(g, ...px(s.player.pos), s.player.yaw, s.player.isMasked);
  }

  /* -------------------------------- city ------------------------------ */

  private drawCity(g: CanvasRenderingContext2D, s: GameSnapshot, t: number, dt: number): void {
    const p = s.player;
    const car = p.inVehicleId ? s.vehicles.find((v) => v.id === p.inVehicleId) : undefined;
    const me = car?.pos ?? p.pos;
    const want = car ? RANGE_FOOT + (RANGE_CAR - RANGE_FOOT) * Math.min(1, Math.abs(car.speed) / 26) : RANGE_FOOT;
    this.range += (want - this.range) * (1 - Math.exp(-3 * dt));
    const scale = RADIUS / this.range;
    const px = (v: Vec2): [number, number] => [CENTER + (v.x - me.x) * scale, CENTER + (v.z - me.z) * scale];

    const [mx, mz] = px({ x: MAP.minX, z: MAP.minZ });
    g.drawImage(this.map, mx, mz, (MAP.maxX - MAP.minX) * scale, (MAP.maxZ - MAP.minZ) * scale);

    // Alarmed buildings throb red
    const throb = 0.5 + 0.5 * Math.sin(t * 9);
    for (const b of CITY_LAYOUT.enterableBuildings) {
      if (!s.alarms[b.id]) continue;
      const [x, y] = px({ x: b.bounds.minX, z: b.bounds.minZ });
      const w = (b.bounds.maxX - b.bounds.minX) * scale;
      const h = (b.bounds.maxZ - b.bounds.minZ) * scale;
      g.fillStyle = `rgba(255,48,64,${0.3 + throb * 0.45})`;
      g.fillRect(x, y, w, h);
      g.strokeStyle = '#ff5a68';
      g.lineWidth = 1.5 + throb;
      g.strokeRect(x, y, w, h);
    }

    this.drawNames(g, s, px, scale, throb);

    for (const c of s.smokeClouds) {
      const [x, y] = px(c.pos);
      const fade = Math.max(0, Math.min(1, c.remainingSec / 2));
      const r = Math.max(5, c.radius * scale);
      const puff = g.createRadialGradient(x, y, r * 0.2, x, y, r * 1.15);
      puff.addColorStop(0, `rgba(236,238,242,${0.92 * fade})`);
      puff.addColorStop(1, 'rgba(236,238,242,0)');
      g.fillStyle = puff;
      g.beginPath();
      g.arc(x, y, r * 1.15, 0, Math.PI * 2);
      g.fill();
    }

    const dot = (v: Vec2, r: number, fill: string, stroke = 'rgba(8,10,16,0.85)'): void => {
      const [x, y] = px(v);
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fillStyle = fill;
      g.fill();
      g.lineWidth = 1.2;
      g.strokeStyle = stroke;
      g.stroke();
    };

    for (const n of s.nodes) {
      const breaker = n.type === 'breaker_box';
      const rear = n.type === 'back_door';
      if ((!breaker && !rear && !LOOT_TYPES.has(n.type)) || (n.status === 'looted' && !rear)) continue;
      if (Math.hypot(n.pos.x - me.x, n.pos.z - me.z) > 40) continue;
      const [x, y] = px(n.pos);
      if (rear) {
        // Same red / green as the keypad on the door itself
        g.fillStyle = 'rgba(8,10,16,0.9)';
        g.fillRect(x - 3.6, y - 4.6, 7.2, 9.2);
        g.fillStyle = n.status === 'looted' ? '#3fe08a' : '#ff5a4d';
        g.fillRect(x - 2.4, y - 3.4, 4.8, 6.8);
        continue;
      }
      const r = n.status === 'jammed' ? 3.4 + throb * 1.6 : 2.7;
      g.beginPath();
      g.moveTo(x, y - r);
      g.lineTo(x + r, y);
      g.lineTo(x, y + r);
      g.lineTo(x - r, y);
      g.closePath();
      g.fillStyle = breaker ? '#7cc4ff' : n.status === 'jammed' ? '#ff4d5a' : n.status === 'drilling' ? '#ff9d3c' : '#ffe07a';
      g.fill();
      g.lineWidth = 1;
      g.strokeStyle = 'rgba(8,10,16,0.85)';
      g.stroke();
    }

    for (const v of s.vehicles) {
      if (v.id === p.inVehicleId) continue;
      if (v.kind === 'getaway') this.carIcon(g, px(v.pos), v, 1);
      else if (v.kind === 'civilian') {
        // Traffic is context, not a threat: small and muted
        const [x, y] = px(v.pos);
        g.fillStyle = 'rgba(214,220,230,0.72)';
        g.fillRect(x - 1.7, y - 1.7, 3.4, 3.4);
      }
      else if (v.sirenOn) {
        const red = Math.floor(t * 5) % 2 === 0;
        const [x, y] = px(v.pos);
        g.beginPath();
        g.arc(x, y, 7.5, 0, Math.PI * 2);
        g.fillStyle = red ? 'rgba(255,59,78,0.35)' : 'rgba(77,139,255,0.4)';
        g.fill();
        dot(v.pos, 4.3, red ? '#ff3b4e' : '#4d8bff', '#ffffff');
      } else dot(v.pos, 3.4, v.occupantDriverId ? '#6d95ff' : '#7d8596');
    }
    for (const n of s.npcs) {
      // Officers riding in a cruiser are already shown by the car
      if (n.role !== 'police' || !n.alive || n.seatedInVehicleId) continue;
      dot(n.pos, 2.6, n.alerted ? (Math.floor(t * 6) % 2 ? '#ff5a68' : '#7ba4ff') : '#7ba4ff');
    }
    g.restore();
    this.caption(g, 'N', CENTER, 11);

    this.drawGoals(g, s, me, px, dt);
    if (pinnedBuilding.id !== p.activeBuildingId) this.drawPin(g, me, px, t);
    this.playerArrow(g, CENTER, CENTER, car?.yaw ?? p.yaw, p.isMasked);
  }

  /** Every enterable building carries its name; the pinned one is ringed as well. */
  private drawNames(g: CanvasRenderingContext2D, s: GameSnapshot, px: (v: Vec2) => [number, number], scale: number, throb: number): void {
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    for (const b of CITY_LAYOUT.enterableBuildings) {
      const label = MAP_LABEL[b.id];
      if (!label) continue;
      const { minX, maxX, minZ, maxZ } = b.bounds;
      const [x, y] = px({ x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 });
      if (Math.hypot(x - CENTER, y - CENTER) > RADIUS + 26) continue;
      const pinned = pinnedBuilding.id === b.id;
      if (pinned) {
        const [left, top] = px({ x: minX, z: minZ });
        g.lineWidth = 1.6 + throb;
        g.strokeStyle = PIN;
        g.strokeRect(left - 2, top - 2, (maxX - minX) * scale + 4, (maxZ - minZ) * scale + 4);
      }
      g.font = `800 ${pinned ? 10 : 9}px system-ui, "Hiragino Sans", sans-serif`;
      g.lineWidth = 3;
      g.strokeStyle = 'rgba(6,8,13,0.92)';
      g.strokeText(label, x, y);
      g.fillStyle = s.alarms[b.id] ? '#ffb0b6' : pinned ? PIN : '#ffffff';
      g.fillText(label, x, y);
    }
  }

  /** Compass arrow on the rim with the distance to the pinned building; over the building itself once it is in range. */
  private drawPin(g: CanvasRenderingContext2D, me: Vec2, px: (v: Vec2) => [number, number], t: number): void {
    const b = pinnedBuilding.id && CITY_LAYOUT.enterableBuildings.find((e) => e.id === pinnedBuilding.id);
    if (!b) return;
    const metres = Math.hypot(b.doorCenter.x - me.x, b.doorCenter.z - me.z);
    const [x, y] = px(b.doorCenter);
    const r = Math.hypot(x - CENTER, y - CENTER);
    const text = `${Math.round(metres)}m`;
    const rim = r > RADIUS - 16;
    if (!rim) {
      const bob = Math.sin(t * 4) * 1.5;
      g.save();
      g.translate(x, y - 9 + bob);
      this.pinArrow(g, Math.PI / 2, 0.85);
      g.restore();
      this.badge(g, x, y - 23 + bob, text, PIN, PIN_INK, 0.85, true);
      return;
    }
    const angle = Math.atan2(y - CENTER, x - CENTER);
    const cx = Math.cos(angle);
    const cy = Math.sin(angle);
    g.save();
    g.translate(CENTER + cx * (RADIUS - 7), CENTER + cy * (RADIUS - 7));
    this.pinArrow(g, angle, 1.1 + 0.1 * Math.sin(t * 5));
    g.restore();
    // One ring further in than the goal badges, so neither hides the other
    this.badge(g, CENTER + cx * (RADIUS - 32), CENTER + cy * (RADIUS - 27), text, PIN, PIN_INK, 1, true);
  }

  private pinArrow(g: CanvasRenderingContext2D, angle: number, zoom: number): void {
    g.rotate(angle);
    g.scale(zoom, zoom);
    g.beginPath();
    g.moveTo(8, 0);
    g.lineTo(-6, -7.5);
    g.lineTo(-2.5, 0);
    g.lineTo(-6, 7.5);
    g.closePath();
    g.fillStyle = PIN;
    g.fill();
    g.lineWidth = 1.6;
    g.strokeStyle = '#ffffff';
    g.stroke();
  }

  /** Nearest fence, the casino and the nearest return gate always stay on the dial; the rest show only in range. */
  private drawGoals(g: CanvasRenderingContext2D, s: GameSnapshot, me: Vec2, px: (v: Vec2) => [number, number], dt: number): void {
    const nearest: Partial<Record<Goal, { node: HeistNodeState; d: number }>> = {};
    for (const n of s.nodes) {
      const look = GOALS[n.type];
      if (!look) continue;
      const d = Math.hypot(n.pos.x - me.x, n.pos.z - me.z);
      const best = nearest[look.goal];
      if (!best || d < best.d) nearest[look.goal] = { node: n, d };
    }
    const limit = RADIUS - 13;
    for (const n of s.nodes) {
      const look = GOALS[n.type];
      if (!look || nearest[look.goal]?.node === n) continue;
      const [x, y] = px(n.pos);
      if (Math.hypot(x - CENTER, y - CENTER) < limit) this.badge(g, x, y, look.label, look.fill, look.ink, 0.8);
    }

    const targets = (Object.keys(nearest) as Goal[]).map((goal) => {
      const [x, y] = px(nearest[goal]!.node.pos);
      const r = Math.hypot(x - CENTER, y - CENTER);
      return { goal, angle: Math.atan2(y - CENTER, x - CENTER), radius: Math.min(limit, r), rim: r > limit };
    });
    // Fan out badges that would overlap on the rim
    for (let pass = 0; pass < 4; pass++) {
      for (let i = 0; i < targets.length; i++) for (let j = i + 1; j < targets.length; j++) {
        const [a, b] = [targets[i], targets[j]];
        if (!a.rim || !b.rim) continue;
        const gap = wrapAngle(b.angle - a.angle);
        const push = (0.36 - Math.abs(gap)) / 2;
        if (push <= 0) continue;
        const dir = gap >= 0 ? 1 : -1;
        a.angle -= dir * push;
        b.angle += dir * push;
      }
    }
    const p = s.player;
    const hot: Record<Goal, boolean> = { fence: p.lootBag.length > 0, casino: false, gate: p.lootBag.length === 0 && s.time.hoursUntilRaid < 3 };
    const ease = 1 - Math.exp(-14 * dt);
    for (const target of targets) {
      const m = this.markers[target.goal];
      if (!m.alive) {
        m.angle = target.angle;
        m.radius = target.radius;
        m.alive = true;
      }
      m.angle = wrapAngle(m.angle + wrapAngle(target.angle - m.angle) * (target.rim ? ease : Math.max(ease, 0.6)));
      m.radius += (target.radius - m.radius) * ease;
      const look = GOALS[nearest[target.goal]!.node.type]!;
      const cx = Math.cos(m.angle);
      const cy = Math.sin(m.angle);
      if (target.rim) {
        g.save();
        g.translate(CENTER + cx * (RADIUS - 2), CENTER + cy * (RADIUS - 2));
        g.rotate(m.angle);
        g.beginPath();
        g.moveTo(4, 0);
        g.lineTo(-4.5, -5.4);
        g.lineTo(-4.5, 5.4);
        g.closePath();
        g.fillStyle = look.fill;
        g.fill();
        g.lineWidth = 1;
        g.strokeStyle = 'rgba(8,10,16,0.8)';
        g.stroke();
        g.restore();
      }
      this.badge(g, CENTER + cx * m.radius, CENTER + cy * m.radius, look.label, look.fill, look.ink, hot[target.goal] ? 1.16 : 1, hot[target.goal]);
    }
  }

  /* ------------------------------- glyphs ----------------------------- */

  private caption(g: CanvasRenderingContext2D, text: string, x: number, y: number): void {
    g.font = '800 10px system-ui, "Hiragino Sans", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 3;
    g.strokeStyle = 'rgba(8,10,16,0.8)';
    g.strokeText(text, x, y);
    g.fillStyle = '#ffffff';
    g.fillText(text, x, y);
  }

  private badge(g: CanvasRenderingContext2D, x: number, y: number, label: string, fill: string, ink: string, zoom = 1, outlined = false): void {
    g.save();
    g.translate(x, y);
    g.scale(zoom, zoom);
    g.font = '800 10px system-ui, "Hiragino Sans", sans-serif';
    const w = Math.max(17, g.measureText(label).width + 8);
    g.beginPath();
    g.roundRect(-w / 2, -8, w, 16, 8);
    g.fillStyle = fill;
    g.fill();
    g.lineWidth = outlined ? 2 : 1.5;
    g.strokeStyle = outlined ? '#ffffff' : 'rgba(8,10,16,0.9)';
    g.stroke();
    g.fillStyle = ink;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(label, 0, 0.5);
    g.restore();
  }

  private carIcon(g: CanvasRenderingContext2D, [x, y]: [number, number], v: VehicleState, zoom: number): void {
    g.save();
    g.translate(x, y);
    g.rotate(-v.yaw);
    g.scale(zoom, zoom);
    g.fillStyle = v.tuning.isSupercar ? '#a06bff' : v.tuning.engineTier === 0 ? '#e3c795' : '#ff4658';
    g.strokeStyle = '#fff3df';
    g.lineWidth = 1.2 / zoom;
    g.beginPath();
    g.roundRect(-2.8, -5.2, 5.6, 10.4, 1.4);
    g.fill();
    g.stroke();
    g.fillStyle = 'rgba(16,22,32,0.75)';
    g.fillRect(-2, -2.4, 4, 1.8);
    g.restore();
  }

  private playerArrow(g: CanvasRenderingContext2D, x: number, y: number, yaw: number, masked: boolean): void {
    g.save();
    g.translate(x, y);
    g.rotate(-yaw);
    g.beginPath();
    g.moveTo(0, -8.5);
    g.lineTo(6, 6.5);
    g.lineTo(0, 3.2);
    g.lineTo(-6, 6.5);
    g.closePath();
    g.fillStyle = masked ? '#ff4d5e' : '#ffffff';
    g.fill();
    g.lineWidth = 1.6;
    g.strokeStyle = '#0a0d14';
    g.stroke();
    g.restore();
  }

  dispose(): void {
    this.canvas.remove();
    this.canvas.width = this.canvas.height = 0;
    this.map.width = this.map.height = 0;
  }
}
