import { CASINO_LAYOUT, CITY_LAYOUT, HOME_BARRICADE_SPEC, HOME_LAYOUT } from '../world/cityLayout';
import type { GameSnapshot, MapId, Vec2, VehicleState } from '../types/contracts';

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
const RANGE_CASINO = 31;
/** Metres the house stretches east at each garage tier. */
const GARAGE_GROWTH = [0, 8.5, 17.5] as const;

/** Static city raster: world area and resolution. */
const MAP = { minX: -360, maxX: 360, minZ: -330, maxZ: 320, ppm: 2 } as const;
/** Heavy response units show up on the dial from this wanted level. */
const CHASE_LEVEL = 3;
const BEACH_Z = 134;
const SHORE_Z = 175;

/** Whether one of the garage's movable walls is up at this expansion tier. */
function wallStands(id: string | undefined, tier: number): boolean {
  if (id === 'garage_wall_tier0') return tier < 1;
  if (id === 'garage_ext1_north') return tier >= 1;
  if (id === 'garage_ext1_east') return tier === 1;
  if (id === 'garage_ext2_north' || id === 'garage_ext2_east') return tier >= 2;
  return true;
}

/** North-up radar: streets, bare footprints, vehicles and live threats. What a building is, the player finds out on foot. */
export class Minimap {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly map: HTMLCanvasElement;
  private dpr = 0;
  private range = RANGE_FOOT;
  private lastTime = 0;
  private currentMap: MapId | null = null;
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

    // Every footprint looks the same, whatever is inside
    for (const b of [...CITY_LAYOUT.decorativeBuildings, ...CITY_LAYOUT.enterableBuildings]) {
      const { minX, minZ, maxX, maxZ } = b.bounds;
      rect('#40444f', minX, minZ, maxX, maxZ);
      g.strokeStyle = '#5d6270';
      g.lineWidth = 0.8;
      g.strokeRect(minX, minZ, maxX - minX, maxZ - minZ);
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
    else if (s.currentMap === 'casino') this.drawCasino(g, s);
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
    const car = s.vehicles.find((v) => (p.inVehicleId ? v.id === p.inVehicleId : v.kind === 'getaway'));
    const me = p.inVehicleId && car ? car.pos : p.pos;
    const house = HOME_LAYOUT.enterableBuildings[0];
    const tier = p.garageTier;
    const grown = GARAGE_GROWTH[tier];
    const mid = { x: (house.bounds.minX + house.bounds.maxX + grown) / 2, z: (house.bounds.minZ + house.bounds.maxZ) / 2 + 1.5 };
    const away = Math.hypot(me.x - mid.x, me.z - mid.z);
    const lean = Math.max(0, away - 13 - grown / 2) / Math.max(1, away);
    const eye = { x: mid.x + (me.x - mid.x) * lean, z: mid.z + (me.z - mid.z) * lean };
    this.range += ((s.raid.active ? RANGE_RAID : RANGE_HOME) + grown / 2 - this.range) * (1 - Math.exp(-4 * dt));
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
    // Garage wings exist only once built
    const wings = house.walls;
    const wing = (id: string): (typeof wings)[number] | undefined => wings.find((w) => w.dynamicId === id);
    for (const [need, id, tone] of [[1, 'garage_ext1_east', '#5f646e'], [2, 'garage_ext2_east', '#39415a']] as const) {
      const east = wing(id);
      if (tier < need || !east) continue;
      const west = wing(need === 1 ? 'garage_wall_tier0' : 'garage_ext1_east')?.x1 ?? b.maxX;
      box(tone, west, Math.min(east.z1, east.z2), east.x1, Math.max(east.z1, east.z2));
    }
    for (const prop of house.interiorProps) {
      if (prop.kind === 'corkboard') continue;
      const { pos: c, size } = prop;
      box(prop.kind === 'rug' ? 'rgba(178,74,54,0.6)' : 'rgba(255,240,214,0.32)', c.x - size.x / 2, c.z - size.z / 2, c.x + size.x / 2, c.z + size.z / 2);
    }
    g.strokeStyle = '#ffe2b4';
    g.lineCap = 'square';
    g.lineWidth = 3;
    for (const w of house.walls) {
      if (!wallStands(w.dynamicId, tier)) continue;
      g.beginPath();
      g.moveTo(...px({ x: w.x1, z: w.z1 }));
      g.lineTo(...px({ x: w.x2, z: w.z2 }));
      g.stroke();
    }
    g.lineCap = 'butt';
    for (const v of s.vehicles) if (v.id !== p.inVehicleId && v.kind !== 'police' && v.kind !== 'tank') this.carIcon(g, px(v.pos), v, 1.9);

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

    const yaw = p.inVehicleId && car ? car.yaw : p.yaw;
    this.playerArrow(g, ...px(me), yaw, p.isMasked);
  }

  /* ------------------------------- casino ----------------------------- */

  /** Gaming floor plan, fixed on the hall. */
  private drawCasino(g: CanvasRenderingContext2D, s: GameSnapshot): void {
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
    for (const prop of hall.interiorProps) box(prop.kind === 'rug' ? 'rgba(224,176,74,0.12)' : 'rgba(255,236,196,0.5)', prop.pos.x, prop.pos.z, prop.size.x, prop.size.z);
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

    for (const v of s.vehicles) {
      if (v.id === p.inVehicleId) continue;
      if (v.kind === 'getaway') this.carIcon(g, px(v.pos), v, 1);
      else if (v.kind === 'tank') {
        if (p.wantedLevel < CHASE_LEVEL) continue;
        const [x, y] = px(v.pos);
        g.save();
        g.translate(x, y);
        g.rotate(-v.yaw);
        g.fillStyle = '#ff6a5c';
        g.strokeStyle = 'rgba(8,10,16,0.9)';
        g.lineWidth = 1.2;
        g.beginPath();
        g.rect(-3.6, -4.6, 7.2, 9.2);
        g.fill();
        g.stroke();
        g.fillRect(-0.9, -8, 1.8, 5);
        g.restore();
      }
      else if (v.kind === 'civilian' || v.kind === 'motorcycle') {
        // Traffic is context, not a threat: small and muted
        const [x, y] = px(v.pos);
        g.fillStyle = 'rgba(214,220,230,0.72)';
        const r = v.kind === 'motorcycle' ? 1.2 : 1.7;
        g.fillRect(x - r, y - r, r * 2, r * 2);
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
    const heli = s.helicopter;
    if (heli?.active && p.wantedLevel >= CHASE_LEVEL) {
      // Spinning blades over a small body
      const [x, y] = px(heli.pos);
      g.lineCap = 'round';
      for (const [w, tone] of [[3.4, 'rgba(8,10,16,0.8)'], [1.6, '#ffd0c8']] as const) {
        g.beginPath();
        for (let i = 0; i < 2; i++) {
          const a = t * 7 + (i * Math.PI) / 2;
          g.moveTo(x - Math.cos(a) * 6, y - Math.sin(a) * 6);
          g.lineTo(x + Math.cos(a) * 6, y + Math.sin(a) * 6);
        }
        g.lineWidth = w;
        g.strokeStyle = tone;
        g.stroke();
      }
      g.lineCap = 'butt';
      dot(heli.pos, 2.4, '#ff6a5c');
    }
    g.restore();
    this.caption(g, 'N', CENTER, 11);

    this.playerArrow(g, CENTER, CENTER, car?.yaw ?? p.yaw, p.isMasked);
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

  private carIcon(g: CanvasRenderingContext2D, [x, y]: [number, number], v: VehicleState, zoom: number): void {
    g.save();
    g.translate(x, y);
    g.rotate(-v.yaw);
    g.scale(zoom, zoom);
    g.fillStyle = v.tuning.isSupercar ? '#a06bff' : v.tuning.engineTier === 0 ? '#e3c795' : '#ff4658';
    g.strokeStyle = '#fff3df';
    g.lineWidth = 1.2 / zoom;
    g.beginPath();
    if (v.kind === 'motorcycle') g.roundRect(-1.2, -4.2, 2.4, 8.4, 1.2);
    else g.roundRect(-2.8, -5.2, 5.6, 10.4, 1.4);
    g.fill();
    g.stroke();
    g.fillStyle = 'rgba(16,22,32,0.75)';
    if (v.kind !== 'motorcycle') g.fillRect(-2, -2.4, 4, 1.8);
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
