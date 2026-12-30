import { useEffect, useRef } from 'react';
import type { BossKind, CharacterId, ChestRewardItem, DraftCard, EnemyKind, PickupKind, SlotSymbolId, StageId, WeaponId } from '../shared';
import { CHARM_BY_ID } from '../shared';
import {
  drawBossIcon, drawBuddyIcon, drawCharacter, drawEnemyIcon, drawPickupIcon,
} from '../render/sprites';
import { drawSlotSymbol, drawStageMotif } from '../render/stageArt';

export type SpriteRef =
  | { type: 'character'; id: CharacterId }
  | { type: 'weapon'; id: WeaponId; evolved?: boolean }
  | { type: 'enemy'; id: EnemyKind }
  | { type: 'boss'; id: BossKind }
  | { type: 'pickup'; id: PickupKind; boss?: boolean }
  | { type: 'symbol'; id: SlotSymbolId }
  | { type: 'stage'; id: StageId };

// One shared 30fps clock for every live portrait on screen.
const listeners = new Set<(t: number) => void>();
let raf = 0;
let lastTick = 0;

function pump(now: number): void {
  raf = listeners.size ? requestAnimationFrame(pump) : 0;
  if (now - lastTick < 32) return;
  lastTick = now;
  for (const fn of listeners) fn(now / 1000);
}

function subscribe(fn: (t: number) => void): () => void {
  listeners.add(fn);
  if (!raf) raf = requestAnimationFrame(pump);
  return () => {
    listeners.delete(fn);
  };
}

function drawRef(ctx: CanvasRenderingContext2D, sprite: SpriteRef, size: number, time: number): void {
  const c = size / 2;
  switch (sprite.type) {
    case 'character':
      drawCharacter(ctx, sprite.id, {
        x: c, y: c + size * 0.05, scale: size / 80, time, expression: 'happy', facingAngle: Math.PI / 2, seed: sprite.id.length,
      });
      break;
    case 'weapon':
      drawBuddyIcon(ctx, sprite.id, c, c + (sprite.evolved ? size * 0.07 : size * 0.02), size / (sprite.evolved ? 52 : 38), sprite.evolved ?? false, time);
      break;
    case 'enemy':
      drawEnemyIcon(ctx, sprite.id, c, c + size * 0.02, size / 64, time);
      break;
    case 'boss':
      drawBossIcon(ctx, sprite.id, c, c + size * 0.07, size / (sprite.id === 'king_pudding' ? 156 : 186), time);
      break;
    case 'symbol':
      drawSlotSymbol(ctx, sprite.id, c, c, size / 66);
      break;
    case 'stage':
      drawStageMotif(ctx, sprite.id, c, c, size * (sprite.id === 'galaxy_patisserie' ? 0.33 : 0.4), size * 0.062);
      break;
    case 'pickup':
      drawPickupIcon(ctx, sprite.id, c, c + (sprite.boss ? size * 0.1 : 0), size / (sprite.id === 'chest' ? (sprite.boss ? 58 : 48) : sprite.id === 'xp_small' || sprite.id === 'coin' ? 21 : 29), sprite.boss);
      break;
  }
}

interface SpriteIconProps {
  sprite: SpriteRef;
  size: number;
  animate?: boolean;
  className?: string;
  label?: string;
}

/** The in-game vector art, reused as UI iconography so menus and play never disagree. */
export function SpriteIcon({ sprite, size, animate = false, className, label }: SpriteIconProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const evolved = sprite.type === 'weapon' && sprite.evolved === true;
  const boss = sprite.type === 'pickup' && sprite.boss === true;
  const { type, id } = sprite;

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    const paint = (t: number): void => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      drawRef(ctx, { type, id, evolved, boss } as SpriteRef, size, t);
    };
    // 0.9s sits clear of every blink window, so still icons have open eyes.
    paint(0.9);
    return animate ? subscribe(paint) : undefined;
  }, [type, id, evolved, boss, size, animate]);

  return (
    <canvas
      ref={ref}
      className={`sprite${className ? ` ${className}` : ''}`}
      style={{ width: size, height: size }}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    />
  );
}

type ItemLike = Pick<DraftCard | ChestRewardItem, 'icon' | 'weaponId' | 'charmId' | 'evolutionId'> & { kind: string };

/** Illustrated icon for any draft card or chest reward. */
export function ItemIcon({ item, size, animate }: { item: ItemLike; size: number; animate?: boolean }) {
  if (item.weaponId) {
    return <SpriteIcon sprite={{ type: 'weapon', id: item.weaponId, evolved: Boolean(item.evolutionId) }} size={size} animate={animate} />;
  }
  if (item.kind === 'coins') return <SpriteIcon sprite={{ type: 'pickup', id: 'coin' }} size={size} />;
  if (item.kind === 'heal') return <SpriteIcon sprite={{ type: 'pickup', id: 'heart' }} size={size} />;
  return (
    <span className="emoji-icon" style={{ fontSize: size * 0.66, width: size, height: size }} aria-hidden="true">
      {item.charmId ? CHARM_BY_ID[item.charmId].icon : item.icon}
    </span>
  );
}
