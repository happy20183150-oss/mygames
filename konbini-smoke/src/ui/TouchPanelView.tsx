import { useEffect, useRef, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import type { EngineInput, GameSnapshot, TouchPanelButton, TouchPanelState } from '../shared';

interface Props {
  state: TouchPanelState;
  /** Reads live engine state: the DOM may still show where a button was before it dodged. */
  getSnapshot: () => GameSnapshot;
  dispatch: (input: EngineInput) => void;
}

const pct = (v: number): string => `${(v * 100).toFixed(2)}%`;

/** A click this soon after a real pointer event is that pointer's own, not assistive tech. */
const POINTER_CLICK_MS = 800;

/** Topmost engine button under a normalized point; the target is painted above the decoys. */
function hitTest(buttons: TouchPanelButton[], x: number, y: number): TouchPanelButton | undefined {
  const hits = buttons.filter((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
  return hits.find((b) => b.isTarget) ?? hits[hits.length - 1];
}

export function TouchPanelView({ state, getSnapshot, dispatch }: Props) {
  const area = useRef<HTMLDivElement>(null);
  const lastPointerAt = useRef(-Infinity);

  useEffect(() => {
    // On window, because a dodging button may be gone by the time the pointer lifts.
    const stamp = (e: PointerEvent): void => {
      if (e.pointerType !== '') lastPointerAt.current = performance.now();
    };
    window.addEventListener('pointerdown', stamp, true);
    window.addEventListener('pointerup', stamp, true);
    return () => {
      window.removeEventListener('pointerdown', stamp, true);
      window.removeEventListener('pointerup', stamp, true);
    };
  }, []);

  /** Client position in the engine's 0..1 space: the padding box, which excludes the border. */
  const locate = (e: ReactPointerEvent): { x: number; y: number } | null => {
    const el = area.current;
    if (!el || el.clientWidth < 1 || el.clientHeight < 1) return null;
    const r = el.getBoundingClientRect();
    return {
      x: (e.clientX - r.left - el.clientLeft) / el.clientWidth,
      y: (e.clientY - r.top - el.clientTop) / el.clientHeight,
    };
  };

  /** Resolves the tap against live rects, never against whichever stale DOM button caught it. */
  const tap = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (e.button > 0) return;
    // Synthetic events carry no usable position; their click activates by id instead.
    if ((e.pointerType as string) === '') return;
    e.preventDefault();
    const at = locate(e);
    const mg = getSnapshot().battle?.activeMinigame;
    if (!at || mg?.kind !== 'touchpanel') return;
    const hit = hitTest(mg.buttons, at.x, at.y);
    dispatch(hit ? { type: 'touchpanel_tap', buttonId: hit.id } : { type: 'touchpanel_miss' });
  };

  // Hover positions only come from precise pointers. A finger tap reports no
  // approach, so buttons never flee from a thumb before it lands.
  const move = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const dragging = e.pointerType !== 'mouse' && e.buttons > 0;
    if (e.pointerType !== 'mouse' && !dragging) return;
    const at = locate(e);
    if (!at) return;
    dispatch({
      type: 'touchpanel_pointer',
      x: Math.min(1, Math.max(0, at.x)),
      y: Math.min(1, Math.max(0, at.y)),
    });
  };

  return (
    <div className="pos" data-testid="touch-panel">
      <div className="pos__head">
        <span className="pos__led" aria-hidden />
        <strong>{state.promptTitle}</strong>
        <span className="pos__steps">{Math.min(state.stepIndex + 1, state.totalSteps)}/{state.totalSteps}</span>
      </div>
      <div
        ref={area}
        className="pos__screen"
        onPointerMove={move}
        onPointerDown={tap}
      >
        <span className="pos__watermark" aria-hidden>年齢確認</span>
        {state.buttons.map((b) => (
          <button
            type="button"
            key={b.id}
            className={`pos-btn ${b.isTarget ? 'pos-btn--yes' : `pos-btn--${b.decoyKind ?? 'minor'}`} ${b.exhaustedMs > 0 ? 'pos-btn--tired' : ''}`}
            style={{ left: pct(b.x), top: pct(b.y), width: pct(b.w), height: pct(b.h) } as CSSProperties}
            data-target={b.isTarget}
            data-button-id={b.id}
            // Keyboard and assistive activation arrive as clicks without a pointer press.
            onClick={(e) => {
              if (e.detail !== 0 && performance.now() - lastPointerAt.current < POINTER_CLICK_MS) return;
              dispatch({ type: 'touchpanel_tap', buttonId: b.id });
            }}
          >
            <kbd aria-hidden>{b.slotIndex}</kbd>
            <span>{b.label}</span>
            {b.exhaustedMs > 0 && <i aria-hidden>ゼェゼェ</i>}
          </button>
        ))}
        {state.lastFeedback && <p className="pos__feedback" key={state.lastFeedback}>{state.lastFeedback}</p>}
      </div>
    </div>
  );
}
