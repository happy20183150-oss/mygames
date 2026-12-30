import { useLayoutEffect, useRef } from 'react';
import type { ItemCategory, StaffRole } from '../shared/types';
import { itemIcons } from './pixelIcons';
import { pen } from './pixel';
import { actor } from './pixelSprites';

export function Miniature({ category, role }: { category?: ItemCategory; role?: StaffRole }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    if (!ref.current || !role) return;
    const p = pen(ref.current);
    p.clearRect(0, 0, 16, 16);
    actor(p, role, 0, 0);
  }, [role]);
  if (category) {
    const Item = itemIcons[category];
    return <Item className="item-icon" />;
  }
  return <canvas ref={ref} width={16} height={16} aria-hidden />;
}
