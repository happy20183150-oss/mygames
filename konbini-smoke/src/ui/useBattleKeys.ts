import { useEffect, type RefObject } from 'react';
import type { EngineInput, GameSnapshot } from '../shared';
import { canUseGadget } from './gadget';
import type { HoldController } from './holdController';

interface Options {
  /** Reads live engine state: a rendered snapshot may lag behind on a slow frame. */
  getSnapshot: () => GameSnapshot;
  holds: HoldController;
  dispatch: (input: EngineInput) => void;
  togglePause: () => void;
  /** Blocks game keys, e.g. while a modal is open. */
  blockedRef: RefObject<boolean>;
}

const STEER: Record<string, -1 | 1> = { KeyA: -1, ArrowLeft: -1, KeyD: 1, ArrowRight: 1 };

function digitOf(code: string): number {
  const m = /^(?:Digit|Numpad)([1-4])$/.exec(code);
  return m ? Number(m[1]) : 0;
}

function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
  );
}

export function useBattleKeys({ getSnapshot, holds, dispatch, togglePause, blockedRef }: Options): void {
  useEffect(() => {
    // Shift is also half of Shift+Tab, so it only counts when tapped on its own.
    let shiftAlone = false;
    const useGadget = (): void => {
      if (canUseGadget(getSnapshot().battle)) dispatch({ type: 'use_gadget' });
    };

    const down = (e: KeyboardEvent): void => {
      if (!e.repeat) shiftAlone = false;
      // A focused hold button has already claimed this key.
      if (e.defaultPrevented) return;
      if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
      const snap = getSnapshot();
      const b = snap.battle;
      if (snap.phase !== 'battle' || !b || blockedRef.current) return;
      if (e.code === 'Escape') {
        e.preventDefault();
        if (!e.repeat) togglePause();
        return;
      }
      // While paused, Space/Enter belong to the pause menu's own buttons.
      if (b.paused) return;

      const mg = b.subPhase === 'minigame' ? b.activeMinigame : null;
      const dir = STEER[e.code];
      if (dir) {
        e.preventDefault();
        if (!e.repeat) holds.pressSteer(e.code, dir);
        return;
      }
      if (e.code === 'Space' || (e.code === 'Enter' && b.subPhase === 'intro')) {
        e.preventDefault();
        if (e.repeat) return;
        if (b.subPhase === 'intro') dispatch({ type: 'skip_intro' });
        else if (mg?.kind === 'balance') dispatch({ type: 'balance_fix_mustache' });
        else if (mg?.kind === 'voice') holds.pressVoice(e.code);
        else if (mg?.kind === 'gaze') dispatch({ type: 'gaze_dodge' });
        return;
      }
      if (e.key === 'Shift') {
        if (!e.repeat) shiftAlone = true;
        return;
      }
      if (e.code === 'KeyQ' || e.code === 'KeyE') {
        if (!e.repeat) useGadget();
        return;
      }
      const n = digitOf(e.code);
      if (!n || e.repeat) return;
      if (mg?.kind === 'interrogation' && n <= 3) {
        dispatch({ type: 'interrogation_answer', choiceIndex: (n - 1) as 0 | 1 | 2 });
      } else if (mg?.kind === 'touchpanel') {
        const btn = mg.buttons.find((x) => x.slotIndex === n);
        if (btn) dispatch({ type: 'touchpanel_tap', buttonId: btn.id });
      }
    };
    const up = (e: KeyboardEvent): void => {
      holds.release(e.code);
      if (e.key === 'Shift') {
        if (shiftAlone && !blockedRef.current) useGadget();
        shiftAlone = false;
        return;
      }
      // Stops a focused button from also "clicking" on Space keyup mid-battle.
      if (e.code !== 'Space' || isTyping(e.target)) return;
      const snap = getSnapshot();
      if (snap.phase === 'battle' && !snap.battle?.paused) e.preventDefault();
    };
    const pointerEnd = (e: PointerEvent): void => holds.release(`p${e.pointerId}`);
    const drop = (): void => {
      shiftAlone = false;
      holds.releaseAll();
    };

    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('pointerup', pointerEnd);
    window.addEventListener('pointercancel', pointerEnd);
    window.addEventListener('blur', drop);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('pointerup', pointerEnd);
      window.removeEventListener('pointercancel', pointerEnd);
      window.removeEventListener('blur', drop);
      holds.releaseAll();
    };
  }, [getSnapshot, holds, dispatch, togglePause, blockedRef]);
}
