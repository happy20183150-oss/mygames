import { useEffect, useRef } from 'react';
import type { AppController } from '../shared/contracts';
import { TEST_IDS } from '../shared/testids';

/**
 * Whole-screen play surface. Presses start on this element, but moves and releases are tracked on
 * `window`: a finger sliding over the pause button or off the edge must never drop a held tether.
 */
export function TouchLayer({ controller }: { controller: AppController }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const active = new Set<number>();
    const norm = (e: PointerEvent): [number, number] => {
      const r = el.getBoundingClientRect();
      const c = (v: number): number => Math.max(0, Math.min(1, v));
      return [c((e.clientX - r.left) / Math.max(1, r.width)), c((e.clientY - r.top) / Math.max(1, r.height))];
    };
    const down = (e: PointerEvent): void => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.cancelable) e.preventDefault();
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* synthetic pointers cannot be captured */
      }
      active.add(e.pointerId);
      const [nx, ny] = norm(e);
      controller.onStagePointerDown(e.pointerId, e.clientX, e.clientY, nx, ny);
    };
    const move = (e: PointerEvent): void => {
      if (!active.has(e.pointerId)) return;
      const [nx, ny] = norm(e);
      controller.onStagePointerMove(e.pointerId, e.clientX, e.clientY, nx, ny);
    };
    const up = (e: PointerEvent): void => {
      if (!active.delete(e.pointerId)) return;
      const [nx, ny] = norm(e);
      controller.onStagePointerUp(e.pointerId, e.clientX, e.clientY, nx, ny);
    };
    const cancel = (e: PointerEvent): void => {
      if (active.delete(e.pointerId)) controller.onStagePointerCancel(e.pointerId);
    };
    // iOS raises its magnifier, callouts and edge-swipe from touch events even with touch-action: none
    const block = (e: Event): void => {
      if (e.cancelable) e.preventDefault();
    };
    el.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    el.addEventListener('touchstart', block, { passive: false });
    el.addEventListener('touchmove', block, { passive: false });
    el.addEventListener('contextmenu', block);
    return () => {
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      el.removeEventListener('touchstart', block);
      el.removeEventListener('touchmove', block);
      el.removeEventListener('contextmenu', block);
      for (const id of active) controller.onStagePointerCancel(id);
      active.clear();
    };
  }, [controller]);

  return <div ref={ref} className="touch-layer" data-testid={TEST_IDS.gameplayTouchLayer} aria-label="プレイエリア" />;
}
