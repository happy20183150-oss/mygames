import { useLayoutEffect, useRef } from 'react';
import type { SportEngineApi } from '../shared/api';
import type { ActiveZone, MatchState, UnitState, VfxCueKind } from '../shared/types';
import { CHARACTERS } from '../shared/characters';
import { ballSprite, colors, sprite, type Pose } from './pixelSprites';
import { animateStadium, arc, glow, line, padX, padY, paintStadium, tau, type Context } from './field';
import type { StadiumAudio } from './audio';

export const intents = {
  DRIBBLE: 'DRIBBLE',
  PASS: 'PASS',
  FLY_PASS: 'FLY PASS',
  SHOOT: 'SHOOT',
  MAKE_RUN: 'RUN',
  PEEL_GUARD: 'PEEL',
  PRESS_CARRIER: 'PRESS',
  INTERCEPT: 'INTERCEPT',
  GOAL_GUARD: 'GUARD',
  BRAWL_KO: 'BRAWL',
  CHASE_BALL: 'CHASE',
  AERIAL_CONTEST: 'AIR',
  RECOVER: 'RECOVER',
  KICKOFF: 'KICKOFF',
};
const HEIGHT_SCALE = 0.85;
const GRAVITY = 640;
const gold = '#ffda64';
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

function zone(c: Context, z: ActiveZone, t: number) {
  const { kind, radius: r } = z,
    p = 1 - z.remainingSec / z.durationSec;
  c.save();
  c.translate(z.x, z.y);
  c.globalAlpha = Math.min(1, (1 - p) * 5);
  if (kind === 'aegis_wall') {
    c.rotate(z.facing);
    const w = (z.height ?? 30) / 2,
      h = (z.width ?? r * 2) / 2;
    const hull = [0, -h, w, -h * 0.75, w, h * 0.75, 0, h, -w, h * 0.75, -w, -h * 0.75, 0, -h];
    line(c, hull, '#37f7c867', 1, true);
    line(c, hull, '#48ffc5', 9);
    line(c, hull, '#e7fff8', 3);
    for (let i = -2; i <= 2; i++) {
      const points: number[] = [];
      for (let j = 0; j <= 6; j++)
        points.push(Math.cos((j * tau) / 6) * w * 0.75, Math.sin((j * tau) / 6) * h * 0.15 + i * h * 0.31);
      line(c, points, '#aeffe8', 2);
    }
  } else if (kind === 'gravity_vortex') {
    glow(c, 0, 0, r, '#ffda4399');
    arc(c, 0, 0, r, '#ffd95e', 3);
    for (let i = 0; i < 5; i++) {
      const a = t * 5 + i * 2,
        b = r * (1 - ((p * 2 + i / 5) % 1));
      arc(c, 0, 0, b, '#fff59b', 4, a, a + 4);
      c.fillStyle = '#fff';
      c.fillRect(Math.cos(a) * b - 3, Math.sin(a) * b - 3, 6, 6);
    }
  } else if (kind === 'thunder_cage') {
    arc(c, 0, 0, r, '#54c7ff88', 14);
    arc(c, 0, 0, r, '#9ffaff', 3);
    for (let i = 0; i < 6; i++) {
      const points: number[] = [];
      for (let j = 0; j <= 10; j++) {
        const a = ((i + j / 10) * tau) / 6 + t;
        const b = r * (1 + Math.sin(i + j * 2 + Math.floor(t * 27)) * 0.13);
        points.push(Math.cos(a) * b, Math.sin(a) * b);
      }
      line(c, points, '#237cff', 8);
      line(c, points, '#f0ffff', 2.5);
    }
  } else if (kind === 'meteor_shockwave') {
    const b = r * Math.sqrt(p);
    glow(c, 0, 0, r, '#ff350cba');
    arc(c, 0, 0, b, '#fc5c17', 18);
    arc(c, 0, 0, b, '#fff281', 6);
    for (let i = 0; i < 24; i++) {
      c.rotate(tau / 24);
      line(c, [b - 12, -7, b + 13 + Math.sin(i * 3) * 14, 0, b - 12, 7], '#ffac22', 1, true);
    }
  } else {
    const dx = (z.targetX ?? z.x + r * Math.cos(z.facing)) - z.x;
    const dy = (z.targetY ?? z.y + r * Math.sin(z.facing)) - z.y;
    c.rotate(Math.atan2(dy, dx));
    const d = Math.hypot(dx, dy),
      sonic = kind === 'sonic_trail';
    line(c, [0, 0, d, 0], sonic ? '#18ddff77' : '#35006cbb', 42);
    for (let i = -1; i <= 1; i++) {
      const points: number[] = [];
      for (let k = 0; k <= 12; k++) points.push((k * d) / 12, i * 13 + Math.sin(k * 2 + t * 22) * 8);
      line(c, points, sonic ? '#6bfaff' : '#c181ff', 4);
    }
    if (!sonic)
      for (const x of [0, d]) {
        c.beginPath();
        c.ellipse(x, 0, 12, 40, 0.3, 0, tau);
        c.fillStyle = '#18052f';
        c.fill();
        c.stroke();
      }
  }
  c.restore();
}

function vectors(c: Context, s: MatchState, u: UnitState) {
  const dest = s.units.find((v) => v.id === u.intentTargetUnitId);
  const x = dest?.x ?? u.intentTargetX,
    y = dest?.y ?? u.intentTargetY,
    col = colors[u.team];
  arc(c, u.x, u.y, CHARACTERS[u.characterId].attackRange, col + '66', 2);
  c.setLineDash([9, 8]);
  c.lineDashOffset = -s.tick / 2;
  line(c, [u.x, u.y, x, y], col + 'dc', 3);
  c.setLineDash([]);
  arc(c, x, y, dest ? dest.radius + 7 : 9, col, 3);
  c.fillStyle = col;
  c.fillRect(x - 3, y - 3, 6, 6);
}

interface DropZone {
  x: number;
  y: number;
  r: number;
  contenders: UnitState[];
}

function getDropZone(s: MatchState): DropZone | null {
  const { isLob, landingX: x, landingY: y, landingRadius: r } = s.ball;
  if (!isLob || x === null || y === null) return null;
  const distance = (u: UnitState) => Math.hypot(u.x - x, u.y - y);
  const contenders = s.units
    .filter((u) => u.actionState !== 'knocked_down' && u.actionState !== 'respawning' && distance(u) <= r)
    .sort(
      (a, b) =>
        b.hp - a.hp ||
        distance(a) - distance(b) ||
        CHARACTERS[b.characterId].poise - CHARACTERS[a.characterId].poise ||
        a.id.localeCompare(b.id),
    );
  return { x, y, r, contenders };
}

function landingZone(c: Context, s: MatchState, drop: DropZone, time: number) {
  const b = s.ball;
  const { x, y, r, contenders } = drop;
  const leader = contenders[0];
  const color = contenders.length === 1 ? colors[leader.team] : gold;
  const countdown = clamp(b.timeToLandSec / Math.max(0.01, b.lobTotalSec), 0, 1);
  c.save();
  const path: number[] = [];
  for (let i = 0; i < 10; i++) {
    const t = (b.timeToLandSec * i) / 10;
    const z = Math.max(0, b.z + b.vz * t - 0.5 * GRAVITY * t * t);
    path.push(b.x + b.vx * t, b.y + b.vy * t - z * HEIGHT_SCALE);
  }
  // Pin the last sample to the engine's exact touchdown despite fixed-step rounding.
  path.push(x, y);
  c.setLineDash([12, 9]);
  c.lineDashOffset = -time * 70;
  line(c, path, '#47dfff60', 7);
  line(c, path, '#d1faff', 3);
  c.lineDashOffset = 0;
  c.setLineDash([10, 6]);
  arc(c, x, y, r, color, 3.5);
  c.fillStyle = color + '22';
  c.fill();
  c.setLineDash([]);
  glow(c, x, y, r, color + '56');
  if (contenders.length > 1) {
    const pulse = (1 + Math.sin(time * 16)) / 2;
    arc(c, x, y, r + 7 + pulse * 4, '#ffbf3288', 5 + pulse * 5);
    arc(c, x, y, r + 7 + pulse * 4, '#fff3ae', 2);
    c.save();
    c.translate(leader.x, leader.y + 11);
    c.scale(1, 0.52);
    glow(c, 0, 0, 54, '#ffbb19f5');
    arc(c, 0, 0, 35, gold, 9);
    arc(c, 0, 0, 35, '#fffde6', 3);
    c.restore();
  } else if (leader) {
    arc(c, x, y, r - 7, color + '66', 10);
    arc(c, x, y, r - 7, color, 2);
  }
  arc(c, x, y, r * countdown, '#fffef0', 3);
  line(c, [x - 10, y, x + 10, y], '#fffef0', 3);
  line(c, [x, y - 10, x, y + 10], '#fffef0', 3);
  c.restore();
}

function unit(c: Context, s: MatchState, u: UnitState, t: number) {
  c.save();
  c.translate(u.x, u.y);
  const col = colors[u.team],
    spec = CHARACTERS[u.characterId],
    state = u.actionState;
  const down = state === 'knocked_down' || state === 'respawning';
  const carrier = s.ball.carrierId === u.id;
  const pose: Pose = down
    ? 'down'
    : state === 'dodge'
      ? 'dodge'
      : state === 'attack_windup'
        ? 'windup'
        : state === 'attack_active' || state === 'skill'
          ? 'attack'
          : state === 'move'
            ? Math.floor(t * 9 + u.slotIndex) % 2
              ? 'run1'
              : 'run2'
            : 'idle';
  c.beginPath();
  c.ellipse(0, 12, 29, 11, 0, 0, tau);
  c.fillStyle = '#021227a8';
  c.fill();
  if (carrier) glow(c, 0, 5, 61, '#ffe24ca1');
  c.beginPath();
  c.ellipse(0, 10, carrier ? 34 : 26, carrier ? 16 : 11, 0, 0, tau);
  c.strokeStyle = carrier ? '#ffea64' : col;
  c.lineWidth = carrier ? 5 : 3;
  c.stroke();
  if (pose === 'attack' || pose === 'windup') {
    const a = (spec.attackArcDeg * Math.PI) / 360,
      r = spec.attackRange;
    c.save();
    c.rotate(u.facing);
    c.beginPath();
    c.moveTo(0, 0);
    c.arc(0, 0, r, -a, a);
    c.closePath();
    c.fillStyle = pose === 'windup' ? '#ff803e60' : col + '80';
    c.fill();
    arc(c, 0, 0, r, pose === 'attack' ? '#fff' : '#ffbc60', pose === 'attack' ? 7 : 3, -a, a);
    if (pose === 'attack') arc(c, 0, 0, r - 10, col, 4, -a + 0.2, a - 0.2);
    c.restore();
  }
  if (down) {
    arc(c, 0, 0, 30, '#071127', 7);
    arc(c, 0, 0, 30, col, 5, -tau / 4, tau * (0.75 - clamp(u.respawnTimer / s.rules.respawnSec, 0, 1)));
  }
  c.save();
  if (Math.cos(u.facing) < 0) c.scale(-1, 1);
  if (pose === 'dodge')
    for (let i = 3; i > 0; i--) {
      c.globalAlpha = 0.42 / i;
      c.drawImage(
        sprite(u.characterId, u.team, pose),
        -31 - i * 17 * Math.abs(Math.cos(u.facing)),
        -45 - i * 17 * Math.sin(u.facing),
        62,
        62,
      );
    }
  c.globalAlpha = down ? 0.38 : u.invulnTimer > 0 && Math.sin(t * 45) > 0 ? 0.62 : 1;
  c.drawImage(sprite(u.characterId, u.team, pose), -31, down ? -31 : pose === 'run1' ? -48 : -45, 62, 62);
  c.restore();
  if (state === 'hitstun') glow(c, 0, -9, 37, '#ffffffd0');
  c.restore();
}

function aerialPill(c: Context, s: MatchState, drop: DropZone, size: number) {
  const { x, y, r, contenders } = drop;
  const [first, second] = contenders;
  const clash = second && first.team !== second.team;
  const accent = !first || clash ? gold : colors[first.team];
  const parts: [string, string][] = [];
  if (!first) {
    parts.push(['DROP · ' + s.ball.timeToLandSec.toFixed(1) + 's', gold]);
  } else if (!second) {
    parts.push([first.playerHandle + ' HP ' + Math.ceil(first.hp), accent]);
  } else {
    const score = (u: UnitState) => u.playerHandle + ' ' + Math.ceil(u.hp);
    parts.push(['★', accent], [score(first), colors[first.team]]);
    parts.push([clash ? 'vs' : '·', '#bfcde1'], [score(second), colors[second.team]]);
    if (contenders.length > 2) parts.push(['+' + (contenders.length - 2), '#ffffff']);
  }
  const { fieldWidth, fieldHeight } = s.rules;
  const fontSize = clamp((12 * (fieldWidth + padX * 2)) / size, 21, 32);
  const font = 'bold ' + fontSize + 'px Arial, sans-serif';
  c.font = font;
  const widths = parts.map(([text]) => c.measureText(text).width);
  const gap = fontSize * 0.4;
  const w = widths.reduce((sum, n) => sum + n + gap, 0) + fontSize;
  const h = fontSize * 1.65;
  const cx = clamp(x, -padX + w / 2 + 14, fieldWidth + padX - w / 2 - 14);
  // Keep the badge on the same side for the whole flight, clear of the incoming ball.
  const above = y - r - 50 - h / 2;
  const below = y + r + 34 + h / 2;
  // Leave room for the pause indicator at the top of the broadcast.
  const minY = -padY + h / 2 + Math.min(fieldHeight / 4, (46 * (fieldWidth + padX * 2)) / size);
  const maxY = fieldHeight + padY - h / 2 - 14;
  const fromBelow = (s.ball.lobOriginY ?? y) > y + r;
  const cy = clamp(below > maxY || (fromBelow && above >= minY) ? above : below, minY, maxY);
  return {
    x: cx,
    y: cy,
    w,
    h,
    draw() {
      c.save();
      c.translate(cx, cy);
      c.beginPath();
      c.roundRect(-w / 2, -h / 2, w, h, h / 2);
      c.fillStyle = '#050e21fa';
      c.fill();
      c.lineWidth = 2.5;
      c.strokeStyle = accent;
      c.stroke();
      c.font = font;
      c.textBaseline = 'middle';
      c.textAlign = 'left';
      let left = -w / 2 + (fontSize + gap) / 2;
      parts.forEach(([text, color], i) => {
        c.fillStyle = color;
        c.fillText(text, left, 1);
        left += widths[i] + gap;
      });
      c.restore();
    },
  };
}

function labels(c: Context, s: MatchState, tactical: boolean, pill: ReturnType<typeof aerialPill> | null) {
  const occupied: { x: number; y: number; w: number }[] = [];
  c.textAlign = 'center';
  c.font = 'bold 16px Arial, sans-serif';
  for (const u of s.units) {
    const col = colors[u.team],
      ace = (u.team === 'A' ? s.teamATactics : s.teamBTactics).aceSlotIndex === u.slotIndex;
    const text =
      u.respawnTimer > 0
        ? 'KO ' + u.respawnTimer.toFixed(1)
        : tactical
          ? intents[u.aiIntent]
          : u.playerHandle;
    const w = Math.max(56, Math.ceil(c.measureText(text).width) + 16);
    const x = clamp(u.x, -padX + w / 2 + 17, s.rules.fieldWidth + padX - w / 2 - 17);
    const ys = [u.y - 66, u.y + 39, u.y - 100, u.y + 73, u.y - 134, u.y + 107, u.y - 168, u.y + 141];
    const clear = (v: number) =>
      !s.units.some((other) => Math.abs(other.x - x) < w / 2 + 24 && v > other.y - 64 && v < other.y + 29);

    const available = ys.filter(
      (v) =>
        v >= -padY + 13 &&
        v <= s.rules.fieldHeight + padY - 21 &&
        (!pill || Math.abs(pill.y - v) > pill.h / 2 + 23 || Math.abs(pill.x - x) > (pill.w + w) / 2 + 4) &&
        !occupied.some((o) => Math.abs(o.y - v) < 32 && Math.abs(o.x - x) < (o.w + w) / 2 + 3),
    );
    const y = available.find(clear) ?? available[0] ?? clamp(ys[0], -padY + 13, s.rules.fieldHeight);
    occupied.push({ x, y, w });
    if (Math.abs(y - u.y) > 77 || y > u.y) line(c, [u.x, u.y + (y > u.y ? 19 : -41), x, y], col + 'a8', 2);
    c.fillStyle = '#040d20ed';
    c.fillRect(x - w / 2, y - 11, w, 31);
    c.fillStyle = tactical ? col : '#f3f7ff';
    c.fillText(text, x, y + 5);
    c.fillStyle = '#38415c';
    c.fillRect(x - w / 2 + 2, y + 9, w - 4, 5);
    c.fillStyle = u.hp / u.maxHp < 0.25 ? '#ffb332' : col;
    c.fillRect(x - w / 2 + 2, y + 9, (w - 4) * clamp(u.hp / u.maxHp, 0, 1), 5);
    c.fillStyle = u.skillCooldown <= 0 ? '#fff499' : '#b19aff';
    c.fillRect(x - w / 2 + 2, y + 16, (w - 4) * (1 - u.skillCooldown / (u.skillMaxCooldown || 1)), 2);
    if (ace) {
      c.fillStyle = '#ffdf6f';
      c.fillText('★', x - w / 2 - 9, y + 5);
    }
    if (Math.abs(u.composure) > 0.15) {
      c.fillStyle = u.composure > 0 ? '#ffad47' : '#b196ff';
      c.fillRect(x + w / 2 + 2, y - 4, 7, 7);
    }
  }
}

const callouts: Partial<Record<VfxCueKind, string>> = {
  goal: 'GOAL!!',
  steal: 'STEAL!',
  perfect_dodge: 'PERFECT!',
  knockdown: 'K.O.!',
  save: 'SAVE!',
  power_shot: 'POWER!',
  volley_shot: 'VOLLEY!',
  aerial_win: 'AIR WIN!',
  fly_pass: 'FLY!',
};
const shakeStrength: Partial<Record<VfxCueKind, number>> = { goal: 8, volley_shot: 6, heavy_hit: 5 };

function volleyBurst(c: Context, x: number, y: number, angle: number, age: number) {
  const progress = age / 0.5;
  const radius = 18 + 110 * Math.sqrt(progress);
  c.save();
  c.translate(x, y);
  c.globalAlpha = 1 - progress;
  arc(c, 0, 0, radius, '#23dfff60', 15);
  arc(c, 0, 0, radius, '#87faff', 4);
  arc(c, 0, 0, radius - 7, gold, 3);

  // The rays snap out along the strike and fade before the ring dissipates.
  const flash = Math.max(0, 1 - age / 0.32);
  if (flash > 0) {
    c.globalAlpha = flash;
    glow(c, 0, 0, 76, '#ffbd24ea');
    c.rotate(angle);
    const base = 8 + 52 * (1 - flash);
    for (let i = 0; i < 12; i++) {
      const length = i % 3 === 0 ? 82 : 45;
      const tip = base + length * flash;
      line(c, [base, -8, tip, 0, base, 8], i % 2 ? '#56f6ff' : gold, 1, true);
      line(c, [base, -3, tip - 4 * flash, 0, base, 3], '#ffffff', 1, true);
      c.rotate(tau / 12);
    }
  }
  c.restore();
}

function effects(c: Context, s: MatchState) {
  const b = s.ball,
    power = b.isPowerShot;
  const altitude = clamp(b.z / 170, 0, 0.72);
  const y = b.y - b.z * HEIGHT_SCALE;
  const scale = 1 + altitude;
  c.save();
  c.translate(b.x, b.y);
  c.scale(1, 0.46);
  c.globalAlpha = 1 - altitude * 0.55;
  glow(c, 0, 0, 25 - altitude * 7, '#010818f0');
  c.restore();
  if (b.z > 12) {
    c.save();
    c.setLineDash([3, 6]);
    line(c, [b.x, b.y, b.x, y], '#e2faff8c', 2);
    c.restore();
  }
  c.save();
  c.lineCap = 'round';
  const color = power ? '#ff992a' : b.isLob ? '#59dfff' : '#88efff';
  b.trail.forEach((pos, i) => {
    const n = (i + 1) / b.trail.length;
    const py = pos.y - pos.z * HEIGHT_SCALE;
    c.globalAlpha = n * 0.63;
    if (b.isLob || power) {
      const next = b.trail[i + 1] ?? b;
      const segment = [pos.x, py, next.x, next.y - next.z * HEIGHT_SCALE];
      line(c, segment, color, n * (power ? 28 : 15));
      line(c, segment, power ? '#ffdf7b' : '#efffff', n * 5);
    } else {
      c.fillStyle = color;
      c.beginPath();
      c.arc(pos.x, py, n * 8, 0, tau);
      c.fill();
    }
  });
  c.restore();
  c.save();
  c.translate(b.x, y);
  c.scale(scale, scale);
  glow(c, 0, 0, power ? 55 : 29, power ? '#ff8900ff' : '#89ffffdc');
  if (power) arc(c, 0, 0, 18, '#fff8ac', 4);
  if (b.z > 18) {
    arc(c, 0, 0, 18, gold, 4);
    arc(c, 0, 0, 16, '#ffffff', 2);
  }
  c.drawImage(ballSprite(Math.floor(Math.abs(b.spin) * 2 + s.tick / 5)), -15, -15, 30, 30);
  c.restore();
  c.textAlign = 'center';
  for (const cue of s.vfxCues) {
    const a = (s.tick - cue.tick) * s.fixedDt;
    const fly = cue.kind === 'fly_pass';
    const win = cue.kind === 'aerial_win';
    const volley = cue.kind === 'volley_shot';
    const duration = fly ? 0.32 : 0.82;
    if (a > duration || a < 0) continue;
    const col = cue.team ? colors[cue.team] : '#ffdf73';
    if (win && a < 0.46) {
      c.save();
      const progress = a / 0.46;
      const radius = 22 + 76 * Math.sqrt(progress);
      c.globalAlpha = 1 - progress;
      arc(c, cue.x, cue.y, radius, '#ffb82999', 18);
      arc(c, cue.x, cue.y, radius, gold, 9);
      arc(c, cue.x, cue.y, radius - 4, '#ffffff', 4);
      c.restore();
    }
    if (volley && a < 0.5) volleyBurst(c, cue.x, cue.y, cue.angle ?? 0, a);
    if (!fly && !volley && a < 0.26) {
      c.save();
      c.translate(cue.x, cue.y);
      c.globalAlpha = 1 - a / 0.26;
      for (let i = 0; i < 8; i++) {
        c.rotate(tau / 8);
        line(c, [12 + a * 134, 0, 23 + a * 180, 0], i % 2 ? '#ffffff' : win ? gold : col, 4);
      }
      c.restore();
    }
    const word = callouts[cue.kind];
    if (word) {
      c.save();
      c.globalAlpha = fly ? 0.85 * (1 - a / duration) : clamp((duration - a) * 3, 0, 1);
      const fontSize = volley ? 34 : win ? 30 : fly ? 19 : 25;
      c.font = 'italic 900 ' + fontSize + 'px Arial, sans-serif';
      c.lineWidth = fly ? 4 : 6;
      const x = clamp(cue.x, 32, s.rules.fieldWidth - 32);
      const y = Math.max(-16, cue.y - (fly || win ? 90 : volley ? 46 : 27) - a * 85);
      c.strokeStyle = '#061028';
      const highlighted = win || cue.kind === 'perfect_dodge';
      c.fillStyle = volley ? gold : highlighted ? '#fff18b' : fly ? '#dcffff' : col;
      c.strokeText(word, x, y);
      c.fillText(word, x, y);
      c.restore();
    }
  }
}

function broadcast(c: Context, s: MatchState) {
  if (!['goal_scored', 'kickoff', 'overtime_kickoff'].includes(s.phase)) return;
  const { fieldWidth: w, fieldHeight: h } = s.rules;
  const goal = s.phase === 'goal_scored' ? s.lastGoal : null;
  const title = goal ? 'GOAL!!' : s.phase === 'overtime_kickoff' ? 'GOLDEN GOAL OVERTIME!' : 'KICKOFF!';
  const col = goal ? colors[goal.team] : s.isOvertime ? '#ffdc76' : colors.A;
  c.save();
  c.translate(w / 2, h / 2);
  const width = Math.min(w * 0.92, s.isOvertime && !goal ? 880 : 560),
    height = goal?.isVolley ? 204 : goal ? 158 : 100;
  c.scale(Math.min(1, w / 760), Math.min(1, w / 760));
  const x = width / 2,
    y = height / 2;
  line(c, [-x + 26, -y, x, -y, x - 26, y, -x, y], '#061027f5', 1, true);
  line(c, [-x + 26, -y, x, -y], col, 5);
  line(c, [-x, y, x - 26, y], goal ? col : colors.B, 5);
  c.textAlign = 'center';
  if (goal?.isVolley) {
    c.beginPath();
    c.roundRect(-126, -y + 14, 252, 36, 18);
    c.fillStyle = '#103044';
    c.fill();
    c.strokeStyle = '#55edff';
    c.lineWidth = 3;
    c.stroke();
    c.font = 'italic 900 24px Arial, sans-serif';
    c.fillStyle = gold;
    c.fillText('DIRECT VOLLEY!', 0, -y + 41, 226);
    c.translate(0, 23);
  }
  c.font = 'italic 1000 67px Arial, sans-serif';
  c.fillStyle = col;
  c.fillText(title, 0, goal ? 1 : 24, width - 70);
  if (goal) {
    const note =
      goal.scorerHandle +
      '  /  ' +
      CHARACTERS[goal.scorerCharacterId].enName +
      (goal.assisterHandle ? '    AST  ' + goal.assisterHandle : '');
    c.font = '900 23px Arial';
    c.fillStyle = 'white';
    c.fillText(note, 21, 50, width - 120);
    c.drawImage(
      sprite(goal.scorerCharacterId, goal.team, 'attack'),
      -Math.min(c.measureText(note).width, width - 120) / 2 - 33,
      17,
      43,
      43,
    );
  }
  c.restore();
}

interface Props {
  engine: SportEngineApi;
  audio: StadiumAudio;
  paused: boolean;
  speed: number;
  showTacticalOverlay: boolean;
  publish: (state: MatchState) => void;
}
export function ArenaCanvas({ engine, audio, paused, speed, showTacticalOverlay, publish }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { fieldWidth, fieldHeight, goalWidth } = engine.getMatchState().rules;
  const w = fieldWidth + padX * 2,
    h = fieldHeight + padY * 2;
  const options = useRef({ paused, speed, showTacticalOverlay, publish });
  useLayoutEffect(() => {
    options.current = { paused, speed, showTacticalOverlay, publish };
  });
  useLayoutEffect(() => {
    const canvas = ref.current!,
      c = canvas.getContext('2d')!;
    const background = document.createElement('canvas');
    let raf = 0,
      previous = 0,
      lastUpdate = 0,
      key = '',
      size = 0,
      ratio = 0;
    let drawn: MatchState | undefined,
      tactical = false;
    const observer = new ResizeObserver(([entry]) => {
      size = entry.contentRect.width;
      ratio = 0;
    });
    observer.observe(canvas);
    size = canvas.clientWidth;
    function frame(now: number) {
      const dt = previous ? Math.min(0.1, (now - previous) / 1000) : 0;
      previous = now;
      const opts = options.current;
      if (!opts.paused && !document.hidden && engine.getMatchState().phase !== 'finished')
        engine.step(dt * opts.speed);
      const s = engine.getMatchState(),
        t = s.tick * s.fixedDt;
      const next = [s.phase, s.scoreA, s.scoreB, s.events.length, s.events.at(-1)?.id, s.seed].join('-');
      if (next !== key || now - lastUpdate >= 80) {
        if (next !== key || (!opts.paused && s.phase !== 'finished')) opts.publish(s);
        lastUpdate = now;
        key = next;
      }
      // Identical snapshots can recur at 0.5x, when paused, or after full time.
      if (
        size > 0 &&
        (s !== drawn || ratio !== window.devicePixelRatio || tactical !== opts.showTacticalOverlay)
      ) {
        drawn = s;
        tactical = opts.showTacticalOverlay;
        audio.observe(s, opts.speed);
        if (ratio !== window.devicePixelRatio) {
          ratio = window.devicePixelRatio;
          canvas.width = background.width = Math.round(size * ratio);
          canvas.height = background.height = Math.round((size * ratio * h) / w);
          const bg = background.getContext('2d')!;
          bg.scale(canvas.width / w, canvas.height / h);
          bg.translate(padX, padY);
          paintStadium(bg, s.rules);
          c.imageSmoothingEnabled = false;
        }
        let shake = 0;
        for (const v of s.vfxCues) {
          const strength = shakeStrength[v.kind];
          if (strength) shake = Math.max(shake, strength * (1 - ((s.tick - v.tick) * s.fixedDt) / 0.29));
        }
        c.save();
        c.fillStyle = '#080e1c';
        c.fillRect(0, 0, canvas.width, canvas.height);
        c.translate(
          Math.round((Math.sin(t * 117) * shake * canvas.width) / w),
          Math.round((Math.cos(t * 96) * shake * canvas.height) / h),
        );
        c.drawImage(background, 0, 0);
        c.scale(canvas.width / w, canvas.height / h);
        c.translate(padX, padY);
        animateStadium(c, s, t);
        for (const z of s.activeZones) zone(c, z, t);
        if (opts.showTacticalOverlay) for (const u of s.units) vectors(c, s, u);
        const drop = getDropZone(s);
        if (drop) landingZone(c, s, drop, t);
        const pill = drop && aerialPill(c, s, drop, size);
        for (const u of [...s.units].sort((a, b) => a.y - b.y)) unit(c, s, u, t);
        labels(c, s, opts.showTacticalOverlay, pill);
        effects(c, s);
        broadcast(c, s);
        pill?.draw();
        c.restore();
      }
      raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [engine, audio, w, h, goalWidth]);
  return (
    <canvas className="arena" ref={ref} style={{ aspectRatio: w + '/' + h }} aria-label="対戦フィールド" />
  );
}
