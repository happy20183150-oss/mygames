import type { BattleState, BattleVisualEffect } from '../shared/types';
import { P, caption, bar, ditherGlow, corners, line, stamp, spark, type Pen } from './pixel';
import { actor, starCoin } from './pixelSprites';
import { fire } from './roomSprites';

const colors = {
  hit: P.y,
  trap_spike: P.w,
  trap_tar: P.m,
  trap_flame: P.o,
  trap_shock: P.C,
  loot_pickup: P.g,
  bombard_warn: P.R,
  bombard_hit: P.o,
  aegis_block: P.G,
};
function effect(p: Pen, e: BattleVisualEffect, t: number) {
  const x = Math.floor(e.x * 16) + 8,
    y = Math.floor(e.y * 16) + 8;
  const c = colors[e.kind],
    f = Math.floor((1 - e.ttl / e.maxTtl) * 6);
  if (e.kind === 'bombard_warn') {
    const r = 11 + (t % 2);
    corners(p, P.R, x - r, y - r, r * 2, r * 2);
    spark(p, x, y, P.o, 5);
  } else {
    const r = e.kind === 'bombard_hit' ? 7 + f * 3 : 3 + f * 2;
    if (e.kind === 'aegis_block') ditherGlow(p, P.t, x, y, 18);
    for (const [dx, dy] of [
      [0, -1],
      [1, 1],
      [-1, 1],
      [1, 0],
      [-1, 0],
      [1, -1],
      [-1, -1],
      [0, 1],
    ]) {
      spark(p, x + dx * r, y + dy * r, c, f < 3 ? 2 : 1);
    }
  }
  if (e.text) caption(p, e.text, x, y - 6 - f * 2, c, 9);
}
const parcel = 'kkkkkkkk kgggggak kammmmak kggyggak kmmgmmbk kammmmbk kkkkkkkk';
export function battleArt(p: Pen, b: BattleState) {
  const t = Math.floor(b.elapsedSeconds * 6);
  for (const d of b.lootDrops)
    if (!d.collected) {
      stamp(p, d.category === 'cash' ? starCoin : parcel, d.x * 16 + 4, d.y * 16 + 6 - (t % 2));
      if (t % 3 === 0) spark(p, d.x * 16 + 11, d.y * 16 + 5, P.w, 1);
    }
  for (const e of b.enemies) {
    if (e.state === 'dead') continue;
    const x = Math.floor(e.x * 16),
      y = Math.floor(e.y * 16);
    actor(p, e.archetype, x, y, e.state === 'advancing' ? t : 0);
    bar(p, e.hp, e.maxHp, P.R, x + 2, y - 3, 12);
    if (e.armor) bar(p, e.armor, 1, P.h, x + 2, y - 1, 12);
    if (e.slowTimer > 0) spark(p, x + 2, y + 11, P.t);
    if (e.burnTimer > 0) stamp(p, fire[t % 2], x + 6, y + 6);
    if (e.shockTimer > 0) spark(p, x + 11, y + 4, P.C, 3);
  }
  for (const d of b.defenders) {
    const x = Math.floor(d.x * 16),
      y = Math.floor(d.y * 16);
    if (d.state === 'downed') {
      stamp(p, 'RR..RR .RRRR. ..RR.. .RRRR. RR..RR', x + 5, y + 7);
      continue;
    }
    actor(p, d.role === 'defender' ? 'defender' : 'hauler', x, y, d.state === 'guarding' ? 0 : t);
    bar(p, d.hp, d.maxHp, P.G, x + 2, y - 2, 12);
    if (d.carryingLootId) stamp(p, parcel, x + 10, y + 7);
  }
  for (const a of b.projectiles) {
    const dx = a.toX - a.fromX,
      dy = a.toY - a.fromY;
    const x = (a.fromX + dx * a.progress) * 16 + 8,
      y = (a.fromY + dy * a.progress) * 16 + 8;
    const n = Math.max(0.1, Math.hypot(dx, dy));
    line(
      p,
      a.kind === 'shock' ? P.C : a.kind === 'flame' ? P.o : P.y,
      x - (7 * dx) / n,
      y - (7 * dy) / n,
      x,
      y,
    );
    if (a.kind === 'shell') stamp(p, '..o.. .kggk ksssk ksssk .kkk.', x - 2, y - 2);
    else if (a.kind === 'flame') stamp(p, fire[t % 2], x - 6, y - 5);
    else if (a.kind === 'slash') line(p, P.w, x - 4, y + 5, x + 5, y - 6);
    else spark(p, x, y, a.kind === 'shock' ? P.C : P.w, 1);
  }
  for (const e of b.effects) effect(p, e, t);
}
