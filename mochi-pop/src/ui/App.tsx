import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  getThemeSpec,
  type MochiGameEngine,
} from '../shared';
import { Backdrop } from './components/canvas';
import { GachaModal } from './components/GachaModal';
import { GameOverModal } from './components/GameOverModal';
import { SkillBar, StatusStrip, TopBar } from './components/Hud';
import { PauseModal } from './components/PauseModal';
import { TitleActions, TitleHero } from './components/TitleScreen';
import { Toasts } from './components/Toasts';
import { ZukanModal } from './components/ZukanModal';
import { useGame } from './useGame';
import '../styles/app.css';

type Panel = 'gacha' | 'zukan' | null;

export function App({ engine }: { engine: MochiGameEngine }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const aiming = useRef<number | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const game = useGame(engine, canvasRef);
  const { hud, sound, sync, setHeldDirection } = game;
  const { phase, profile, skills } = hud;
  const theme = getThemeSpec(profile.selectedTheme);
  const inGame = phase !== 'title';

  const openPanel = (next: Exclude<Panel, null>): void => {
    sound.play('tap');
    setPanel(next);
  };
  const closePanel = useCallback(() => {
    sound.play('close');
    setPanel(null);
  }, [sound]);

  const toggleMute = useCallback(() => {
    const { muted } = engine.getState().profile;
    engine.setAudioSettings({ muted: !muted });
    sync();
    sound.play('tap');
  }, [engine, sound, sync]);

  const toggleBgm = useCallback(() => {
    const { bgmEnabled } = engine.getState().profile;
    engine.setAudioSettings({ bgmEnabled: !bgmEnabled });
    sync();
    sound.play('tap');
  }, [engine, sound, sync]);

  const setPaused = useCallback(
    (paused: boolean) => {
      aiming.current = null;
      setHeldDirection(0);
      engine.setPaused(paused);
      sound.play(paused ? 'close' : 'tap');
      sync();
    },
    [engine, setHeldDirection, sound, sync],
  );

  // The skills announce themselves through engine events; only a refusal needs its own sound.
  const castSkill = useCallback(
    (activate: () => boolean) => {
      if (!activate()) sound.play('nope');
      sync();
    },
    [sound, sync],
  );
  const castRainbow = useCallback(() => castSkill(() => engine.activateRainbowStar()), [engine, castSkill]);
  const castShake = useCallback(() => castSkill(() => engine.activatePuniShake()), [engine, castSkill]);
  const togglePop = useCallback(
    () =>
      castSkill(() => {
        const ok = engine.toggleSparklePopMode();
        if (ok) sound.play('tap');
        return ok;
      }),
    [engine, sound, castSkill],
  );

  // Browsers only allow audio after a gesture, whichever control receives it first.
  useEffect(() => {
    const unlock = (): void => sound.unlock();
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('pointerup', unlock, true);
    window.addEventListener('keydown', unlock, true);
    return () => {
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('pointerup', unlock, true);
      window.removeEventListener('keydown', unlock, true);
    };
  }, [sound]);

  useEffect(() => {
    const held = new Set<string>();
    const applyHeld = (): void => {
      setHeldDirection((held.has('ArrowRight') ? 1 : 0) - (held.has('ArrowLeft') ? 1 : 0));
    };
    const onDown = (e: KeyboardEvent): void => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape') {
        if (e.repeat) return;
        if (panel) closePanel();
        else if (skills.sparklePopTargeting) togglePop();
        else if (phase === 'playing') setPaused(true);
        else if (phase === 'paused') setPaused(false);
        return;
      }
      if ((e.key === 'm' || e.key === 'M') && !e.repeat) {
        toggleMute();
        return;
      }
      if (phase !== 'playing' || panel) return;
      switch (e.key) {
        case 'ArrowLeft':
        case 'ArrowRight':
          e.preventDefault();
          if (!e.repeat) {
            // A tap nudges at once; holding glides.
            engine.moveCraneBy(e.key === 'ArrowLeft' ? -8 : 8);
            held.add(e.key);
            applyHeld();
          }
          break;
        case ' ':
        case 'Enter':
          if (e.target instanceof HTMLButtonElement) return;
          e.preventDefault();
          if (!e.repeat && !skills.sparklePopTargeting) engine.dropCurrent();
          break;
        case '1':
          if (!e.repeat) castRainbow();
          break;
        case '2':
          if (!e.repeat) castShake();
          break;
        case '3':
          if (!e.repeat) togglePop();
          break;
      }
    };
    const onUp = (e: KeyboardEvent): void => {
      if (held.delete(e.key)) applyHeld();
    };
    const release = (): void => {
      held.clear();
      applyHeld();
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', release);
    return () => {
      release();
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', release);
    };
  }, [
    closePanel, engine, panel, phase, setHeldDirection, setPaused, skills.sparklePopTargeting,
    toggleMute, togglePop, castRainbow, castShake,
  ]);

  // --- pointer ------------------------------------------------------------

  const toArena = (e: PointerEvent<HTMLCanvasElement>): { x: number; y: number } => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * ARENA_WIDTH,
      y: ((e.clientY - rect.top) / rect.height) * ARENA_HEIGHT,
    };
  };

  const onPointerDown = (e: PointerEvent<HTMLCanvasElement>): void => {
    if (e.button !== 0) return;
    const { x, y } = toArena(e);
    // Ask the engine rather than React: the HUD copy may be a few frames old.
    const state = engine.getState();
    if (state.phase === 'title') {
      sound.unlock();
      game.pokeTitle(x, y);
      return;
    }
    if (state.phase !== 'playing') return;
    if (state.skills.sparklePopTargeting) {
      if (!engine.tryPopAt(x, y)) sound.play('nope');
      sync();
      return;
    }
    if (aiming.current !== null) return;
    aiming.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic pointers cannot be captured; aiming still works inside the canvas.
    }
    engine.setCraneX(x);
  };

  const onPointerMove = (e: PointerEvent<HTMLCanvasElement>): void => {
    if (phase !== 'playing') return;
    const hovering = e.pointerType === 'mouse' && aiming.current === null;
    if (hovering || aiming.current === e.pointerId) engine.setCraneX(toArena(e).x);
  };

  const onPointerUp = (e: PointerEvent<HTMLCanvasElement>): void => {
    if (aiming.current !== e.pointerId) return;
    aiming.current = null;
    engine.setCraneX(toArena(e).x);
    engine.dropCurrent();
  };

  const cssVars = {
    '--accent': theme.accentColor,
    '--world-0': theme.bgGradient[0],
    '--world-1': theme.bgGradient[1],
    '--world-2': theme.bgGradient[2],
    '--border': theme.jarBorder,
  } as CSSProperties;
  const dialogOpen = panel !== null || phase === 'paused' || phase === 'gameover';

  return (
    <div className="app" style={cssVars}>
      <main
        className="stage"
        data-phase={phase}
        data-theme={theme.id}
        data-fever={hud.feverActive}
        data-danger={hud.danger}
      >
        <Backdrop themeId={theme.id} />
        <div className="scene" inert={dialogOpen}>
          {inGame && (
            <TopBar hud={hud} onToggleMute={toggleMute} onToggleBgm={toggleBgm} onPause={() => setPaused(true)} />
          )}
          {inGame && <StatusStrip hud={hud} />}
          <div className="playfield" key="playfield">
            <canvas
              ref={canvasRef}
              className="jar"
              role="img"
              aria-label="もちもちのびん"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={() => {
                aiming.current = null;
              }}
              onContextMenu={(e) => e.preventDefault()}
            />
            {skills.sparklePopTargeting && (
              <div className="target-banner">
                <span>消したいもちをタップ！</span>
                <button type="button" onClick={togglePop}>
                  やめる
                </button>
              </div>
            )}
          </div>
          {inGame ? (
            <SkillBar hud={hud} onRainbow={castRainbow} onShake={castShake} onPop={togglePop} />
          ) : (
            <TitleActions
              hud={hud}
              onPlay={game.start}
              onZukan={() => openPanel('zukan')}
              onGacha={() => openPanel('gacha')}
            />
          )}
          {!inGame && <TitleHero hud={hud} onToggleMute={toggleMute} onToggleBgm={toggleBgm} />}
        </div>
        {inGame && <Toasts toasts={game.toasts} onDone={game.dismissToast} />}
        {phase === 'paused' && (
          <PauseModal
            hud={hud}
            onResume={() => setPaused(false)}
            onRestart={game.start}
            onTitle={game.toTitle}
            onToggleMute={toggleMute}
            onToggleBgm={toggleBgm}
          />
        )}
        {phase === 'gameover' && (
          <GameOverModal
            hud={hud}
            isNewBest={game.isNewBest}
            covered={panel !== null}
            onRetry={game.start}
            onGacha={() => openPanel('gacha')}
            onTitle={game.toTitle}
          />
        )}
        {panel === 'gacha' && (
          <GachaModal engine={engine} hud={hud} sound={sound} sync={sync} onClose={closePanel} />
        )}
        {panel === 'zukan' && <ZukanModal hud={hud} onClose={closePanel} />}
      </main>
    </div>
  );
}
