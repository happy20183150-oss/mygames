import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { GameEngineAPI, GamePhase, StickInputVisual } from '../shared';
import { KawaiiSynth } from '../audio/synth';
import type { UiSound } from '../audio/synth';
import { GameRenderer } from '../render/renderer';
import { VfxManager } from '../render/vfx';
import { AtelierSheet } from './AtelierSheet';
import { ChestRouletteModal } from './ChestRouletteModal';
import { EncyclopediaSheet } from './EncyclopediaSheet';
import { HudOverlay } from './HudOverlay';
import { LevelUpModal } from './LevelUpModal';
import { MissionsSheet } from './MissionsSheet';
import { PauseModal } from './PauseModal';
import { ResultModal } from './ResultModal';
import { TitleScreen } from './TitleScreen';
import type { SheetId } from './TitleScreen';
import '../styles/app.css';

const HUD_INTERVAL = 1 / 15;
const STICK_RADIUS = 52;
const DEAD_ZONE = 7;

const MOVE_KEYS: Record<string, readonly [number, number]> = {
  ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0],
  ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1],
};

interface Drag {
  id: number;
  ox: number;
  oy: number;
  x: number;
  y: number;
}

export function App({ engine }: { engine: GameEngineAPI }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const synth = useMemo(() => new KawaiiSynth(), []);
  const drag = useRef<Drag | null>(null);
  const keys = useRef(new Set<string>());
  // The engine mutates one snapshot in place, so React is told when to look again.
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  const [sheet, setSheet] = useState<SheetId | null>(null);
  // Misses carry no rewards to key on, and two chests can open back to back.
  const chestSerial = useRef(0);

  const play = useCallback((s: UiSound) => synth.play(s), [synth]);

  // --- main loop -----------------------------------------------------------
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const renderer = new GameRenderer(canvas);
    const vfx = new VfxManager();
    let raf = 0;
    let last = performance.now();
    let time = 0;
    let sinceHud = 0;
    let phase: GamePhase | null = null;
    let revision = -1;
    let measure = 0;

    const fit = (): void => {
      renderer.resize();
      engine.setViewport(renderer.width, renderer.height);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(canvas);

    const applyInput = (): void => {
      const d = drag.current;
      if (d) {
        let dx = d.x - d.ox;
        let dy = d.y - d.oy;
        const len = Math.hypot(dx, dy);
        if (len > STICK_RADIUS) {
          // The base trails an over-extended thumb, so reversing is always instant.
          const pull = (len - STICK_RADIUS) * 0.22;
          d.ox += (dx / len) * pull;
          d.oy += (dy / len) * pull;
          dx = (dx / len) * STICK_RADIUS;
          dy = (dy / len) * STICK_RADIUS;
        }
        const used = Math.min(len, STICK_RADIUS);
        const mag = used < DEAD_ZONE ? 0 : Math.min(1, (used - DEAD_ZONE) / (STICK_RADIUS * 0.62));
        const visual: StickInputVisual = { active: true, originX: d.ox, originY: d.oy, currentX: d.ox + dx, currentY: d.oy + dy };
        engine.setMoveInput(used ? (dx / used) * mag : 0, used ? (dy / used) * mag : 0, visual);
        return;
      }
      let x = 0;
      let y = 0;
      for (const code of keys.current) {
        const v = MOVE_KEYS[code];
        if (v) {
          x += v[0];
          y += v[1];
        }
      }
      x = Math.sign(x);
      y = Math.sign(y);
      const n = Math.hypot(x, y) || 1;
      engine.setMoveInput(x / n, y / n);
    };

    const frame = (now: number): void => {
      raf = requestAnimationFrame(frame);
      const real = Math.min(0.25, Math.max(0, (now - last) / 1000));
      last = now;
      const dt = Math.min(0.05, real);
      time += dt;
      if (engine.getSnapshot().phase === 'playing') applyInput();
      engine.step(dt);
      const snap = engine.getSnapshot();
      const events = engine.consumeEvents();
      for (const e of events) if (e.type === 'chest_open') chestSerial.current++;
      vfx.update(dt, snap, renderer.width, renderer.height);
      vfx.ingestEvents(events, snap);
      synth.update(snap);
      synth.handleEvents(events);
      if (snap.phase === 'title' && now >= measure) {
        // The parade stands in whatever space the menu leaves, on any screen height.
        measure = now + 250;
        const gap = canvas.parentElement?.querySelector('.title-gap')?.getBoundingClientRect();
        const top = canvas.getBoundingClientRect().top;
        if (gap) renderer.titleBand = { top: gap.top - top, bottom: gap.bottom - top };
      }
      renderer.render(snap, vfx, time, real);

      sinceHud += dt;
      const changed = snap.phase !== phase || snap.uiRevision !== revision;
      if (changed || (snap.phase === 'playing' && sinceHud >= HUD_INTERVAL)) {
        if (snap.phase !== phase && snap.phase === 'playing' && document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
        phase = snap.phase;
        revision = snap.uiRevision;
        sinceHud = 0;
        refresh();
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [engine, synth]);

  // --- actions ---------------------------------------------------------------
  const pick = useCallback((i: number) => {
    if (!engine.getSnapshot().activeDraft?.cards[i]) return;
    play('pick');
    engine.pickDraftCard(i);
  }, [engine, play]);
  const pause = useCallback(() => {
    play(engine.getSnapshot().phase === 'paused' ? 'boop' : 'back');
    engine.togglePause();
  }, [engine, play]);
  const mute = useCallback(() => {
    engine.toggleMute();
    synth.setMuted(engine.getSnapshot().save.soundMuted);
    play('boop');
  }, [engine, play, synth]);
  const toTitle = useCallback(() => {
    play('back');
    engine.returnToTitle();
  }, [engine, play]);

  // --- keyboard, audio unlock, tab visibility -------------------------------
  useEffect(() => {
    const down = (e: KeyboardEvent): void => {
      synth.unlock();
      const phase = engine.getSnapshot().phase;
      if (e.code === 'Escape') {
        if (phase === 'playing' || phase === 'paused') pause();
        else if (phase === 'title') setSheet(null);
        return;
      }
      if (phase === 'playing') {
        if (MOVE_KEYS[e.code]) {
          keys.current.add(e.code);
          e.preventDefault();
        } else if (e.code === 'Space' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
          e.preventDefault();
          if (!e.repeat) engine.triggerDash();
        }
      } else if (phase === 'levelup' && !e.repeat) {
        const m = /^(?:Digit|Numpad)([1-3])$/.exec(e.code);
        if (m) pick(Number(m[1]) - 1);
      }
    };
    const up = (e: KeyboardEvent): void => {
      keys.current.delete(e.code);
    };
    const release = (): void => {
      keys.current.clear();
      drag.current = null;
    };
    const visibility = (): void => {
      if (document.hidden) {
        release();
        if (engine.getSnapshot().phase === 'playing') engine.togglePause();
        synth.suspend();
      } else synth.resume();
    };
    const unlock = (): void => synth.unlock();
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', release);
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('touchend', unlock, true);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', release);
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('touchend', unlock, true);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [engine, pause, pick, synth]);

  // --- drag-anywhere stick -----------------------------------------------------
  const point = (e: React.PointerEvent): { x: number; y: number } => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const endDrag = (e: React.PointerEvent): void => {
    if (drag.current?.id === e.pointerId) drag.current = null;
  };

  const snap = engine.getSnapshot();
  const { phase, save } = snap;
  const inRun = phase !== 'title';

  return (
    <div className="app">
      <div className="frame">
        <canvas
          ref={canvasRef}
          className="stage"
          data-testid="game-canvas"
          aria-label="ゲーム画面"
          onPointerDown={(e) => {
            if (drag.current || engine.getSnapshot().phase !== 'playing' || e.button > 0) return;
            const { x, y } = point(e);
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // Synthetic pointers cannot be captured; dragging still works inside the canvas.
            }
            drag.current = { id: e.pointerId, ox: x, oy: y, x, y };
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (d?.id !== e.pointerId) return;
            const { x, y } = point(e);
            d.x = x;
            d.y = y;
          }}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onLostPointerCapture={endDrag}
          onContextMenu={(e) => e.preventDefault()}
        />

        {phase === 'title' && <TitleScreen engine={engine} save={save} play={play} onOpen={setSheet} />}
        {phase === 'title' && sheet === 'atelier' && <AtelierSheet engine={engine} save={save} play={play} onClose={() => { play('back'); setSheet(null); }} />}
        {phase === 'title' && sheet === 'encyclopedia' && <EncyclopediaSheet save={save} play={play} onClose={() => { play('back'); setSheet(null); }} />}
        {phase === 'title' && sheet === 'missions' && <MissionsSheet engine={engine} save={save} play={play} onClose={() => { play('back'); setSheet(null); }} />}

        {inRun && phase !== 'gameover' && phase !== 'victory' && (
          <HudOverlay snap={snap} onDash={() => engine.triggerDash()} onPause={pause} onMute={mute} />
        )}
        {phase === 'levelup' && snap.activeDraft && (
          <LevelUpModal
            key={snap.activeDraft.levelReached}
            offer={snap.activeDraft}
            onPick={pick}
            onReroll={() => { if (engine.rerollDraft()) play('reroll'); }}
          />
        )}
        {phase === 'chest' && snap.activeChest && (
          <ChestRouletteModal
            key={`${chestSerial.current}:${snap.activeChest.reels.join('-')}`}
            chest={snap.activeChest}
            play={play}
            onConfirm={() => { play(engine.getSnapshot().activeChest?.won ? 'claim' : 'boop'); engine.confirmChest(); }}
          />
        )}
        {phase === 'paused' && (
          <PauseModal characterId={snap.player.characterId} muted={save.soundMuted} onResume={pause} onMute={mute} onTitle={toTitle} />
        )}
        {(phase === 'gameover' || phase === 'victory') && snap.runSummary && (
          <ResultModal
            summary={snap.runSummary}
            characterId={snap.player.characterId}
            canContinue={phase === 'victory'}
            onContinue={() => { play('start'); engine.continueEndless(); }}
            onRetry={() => { play('start'); engine.startRun(); }}
            onTitle={toTitle}
          />
        )}
        <p className="rotate-hint">たて向きにすると あそびやすいよ！</p>
      </div>
      <p className="keys" aria-label="キーボード操作">
        <span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> いどう</span>
        <span><kbd>Space</kbd> ダッシュ</span>
        <span><kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> レシピ</span>
        <span><kbd>Esc</kbd> ポーズ</span>
      </p>
    </div>
  );
}

export default App;
