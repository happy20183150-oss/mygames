import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  STAGES,
  STAGE_BY_ID,
  type DisguiseLoadout,
  type EngineInput,
  type GameSnapshot,
  type KonbiniEngine,
  type StageDef,
  type StageId,
} from '../shared';
import { SoundEngine } from '../audio/soundEngine';
import { KonbiniScene, type SceneFrame } from '../render/konbiniScene';
import { BattleHud } from './BattleHud';
import { EncyclopediaModal } from './EncyclopediaModal';
import { HoldController } from './holdController';
import { MinigamePanel } from './MinigamePanel';
import { PauseModal } from './PauseModal';
import { PrepScreen } from './PrepScreen';
import { ResultReceiptModal } from './ResultReceiptModal';
import { SceneCanvas } from './SceneCanvas';
import { TitleScreen } from './TitleScreen';
import { useBattleKeys } from './useBattleKeys';
import '../styles/app.css';

const MAX_STEP_MS = 50;
const HUD_INTERVAL_MS = 33;
const IDLE_SYNC_MS = 250;

/** The stage the scene should depict for a given snapshot. */
function stageOf(snap: GameSnapshot): StageDef {
  return STAGE_BY_ID[snap.battle?.stageId ?? (snap.phase === 'result' ? snap.result?.stageId : undefined) ?? snap.selectedStageId];
}

/** Locates the DOM placeholder that marks where the actors must stay visible. */
function readFrame(): SceneFrame | null {
  const el = document.querySelector('[data-scene-frame]');
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
}

export function App({ engine }: { engine: KonbiniEngine }) {
  const [snap, setSnap] = useState<GameSnapshot>(() => engine.getSnapshot());
  const [bookOpen, setBookOpen] = useState(false);
  const bookRef = useRef(false);
  bookRef.current = bookOpen;

  const scene = useMemo(
    () => new KonbiniScene(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false),
    [],
  );
  const sound = useMemo(() => new SoundEngine(), []);
  const holds = useMemo(() => new HoldController(engine), [engine]);

  const refresh = useCallback((): GameSnapshot => {
    const next = engine.getSnapshot();
    setSnap(next);
    return next;
  }, [engine]);

  /** Runs an engine command, then reflects it in React immediately. */
  const act = useCallback(
    (fn: () => void): void => {
      fn();
      refresh();
    },
    [refresh],
  );

  const getSnapshot = useCallback((): GameSnapshot => engine.getSnapshot(), [engine]);
  const dispatch = useCallback((input: EngineInput): void => engine.dispatch(input), [engine]);

  const setPaused = useCallback(
    (paused: boolean): void => {
      if (paused) {
        // Ask the engine, not React: the outro may have begun since the last paint.
        const b = engine.getSnapshot().battle;
        if (!b || b.subPhase === 'outro') return;
        holds.releaseAll();
      }
      sound.ui('pause');
      act(() => engine.setPaused(paused));
    },
    [act, engine, holds, sound],
  );
  const togglePause = useCallback((): void => {
    const b = engine.getSnapshot().battle;
    if (b) setPaused(!b.paused);
  }, [engine, setPaused]);

  useBattleKeys({ getSnapshot, holds, dispatch, togglePause, blockedRef: bookRef });

  /* ---------------------------- main loop ---------------------------- */
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let lastPaint = 0;
    let idleKey = '';
    let phase = '';

    const frame = (now: number): void => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(MAX_STEP_MS, Math.max(0, now - last));
      last = now;

      engine.step(dt);
      const s = engine.getSnapshot();
      const stage = stageOf(s);

      for (const ev of engine.drainEvents()) {
        sound.play(ev);
        scene.handleEvent(ev, stage);
      }
      holds.sync(s.battle);
      sound.update(s);
      scene.render(
        {
          view: s.phase,
          stage,
          loadout: s.phase === 'result' && s.result ? s.result.loadout : s.loadout,
          battle: s.phase === 'battle' ? s.battle : null,
          victory: s.phase === 'result' ? (s.result?.victory ?? null) : null,
          frame: s.phase === 'prep' ? null : readFrame(),
        },
        dt,
      );

      const phaseKey = `${s.phase}|${s.battle?.subPhase ?? ''}|${s.battle?.waveIndex ?? ''}|${s.battle?.paused ?? ''}`;
      if (phaseKey !== phase) {
        phase = phaseKey;
        lastPaint = now;
        setSnap(s);
        return;
      }
      if (s.phase === 'battle') {
        // Dodging buttons need every frame; plain meters are fine at ~30fps.
        const fast = s.battle?.activeMinigame?.kind === 'touchpanel' || s.battle?.activeMinigame?.kind === 'gaze';
        if (!s.battle?.paused && (fast || now - lastPaint >= HUD_INTERVAL_MS)) {
          lastPaint = now;
          setSnap(s);
        }
      } else if (now - lastPaint >= IDLE_SYNC_MS) {
        lastPaint = now;
        const key = JSON.stringify(s);
        if (key !== idleKey) {
          idleKey = key;
          setSnap(s);
        }
      }
    };
    raf = requestAnimationFrame(frame);

    const unlock = (): void => sound.unlock();
    const onVisibility = (): void => {
      if (document.hidden) {
        holds.releaseAll();
        const b = engine.getSnapshot().battle;
        if (b && !b.paused && b.subPhase !== 'outro') engine.setPaused(true);
        sound.suspend();
      } else {
        last = performance.now();
        sound.resume();
      }
    };
    const onFonts = (): void => scene.invalidate();
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
    document.addEventListener('visibilitychange', onVisibility);
    document.fonts?.addEventListener('loadingdone', onFonts);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('keydown', unlock, true);
      document.removeEventListener('visibilitychange', onVisibility);
      document.fonts?.removeEventListener('loadingdone', onFonts);
      sound.dispose();
    };
  }, [engine, holds, scene, sound]);

  useEffect(() => sound.setMuted(snap.save.muted), [snap.save.muted, sound]);

  // A button that was just clicked must not swallow the next Space press.
  useEffect(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }, [snap.phase]);

  /* ----------------------------- commands ----------------------------- */
  const toggleMute = (): void => {
    const muted = !snap.save.muted;
    sound.setMuted(muted);
    if (!muted) sound.ui('tap');
    act(() => engine.setMuted(muted));
  };
  const openPrep = (stageId?: StageId): void => {
    sound.ui('confirm');
    act(() => engine.openPrep(stageId));
  };
  const begin = (fn: () => void): void => {
    holds.releaseAll();
    scene.clearFx();
    sound.ui('confirm');
    act(fn);
  };
  const toTitle = (): void => {
    holds.releaseAll();
    scene.clearFx();
    sound.stopVoice();
    sound.ui('tap');
    act(() => engine.returnToTitle());
  };
  const openBook = (): void => {
    sound.ui('tap');
    setBookOpen(true);
  };

  const { phase, battle, result, save } = snap;
  const stage = stageOf(snap);
  const nextStage = result ? STAGES[STAGES.findIndex((s) => s.id === result.stageId) + 1] : undefined;

  return (
    <div className={`app app--${phase}`} data-phase={phase} data-stage={stage.id} onContextMenu={(e) => phase === 'battle' && e.preventDefault()}>
      {phase !== 'prep' && (
        <div className="scene-host">
          <SceneCanvas scene={scene} label={`${stage.storeName}のレジ前。38歳（設定）と${stage.clerkName}`} />
        </div>
      )}

      {phase === 'title' && (
        <TitleScreen
          save={save}
          onPlay={() => openPrep()}
          onEndless={() => begin(() => engine.startEndless())}
          onBook={openBook}
          onToggleMute={toggleMute}
        />
      )}

      {phase === 'prep' && (
        <PrepScreen
          snap={snap}
          scene={scene}
          onBack={toTitle}
          onSelectStage={(id) => {
            sound.ui('tap');
            act(() => engine.selectStage(id));
          }}
          onEquip={(partial: Partial<DisguiseLoadout>) => {
            sound.ui('equip');
            act(() => engine.setLoadout(partial));
          }}
          onLocked={() => sound.ui('deny')}
          onStart={() => begin(() => engine.startStage(snap.selectedStageId))}
          onToggleMute={toggleMute}
        />
      )}

      {phase === 'battle' && battle && (
        <div className="battle">
          <BattleHud battle={battle} stage={stage} onPause={() => setPaused(true)} />
          <div className="battle__frame" data-scene-frame />
          <MinigamePanel battle={battle} stage={stage} loadout={snap.loadout} holds={holds} getSnapshot={getSnapshot} dispatch={dispatch} />
          {battle.paused && (
            <PauseModal
              stage={stage}
              muted={save.muted}
              onResume={() => setPaused(false)}
              onRetry={() => begin(() => (battle.mode === 'endless' ? engine.startEndless() : engine.startStage(battle.stageId)))}
              onTitle={toTitle}
              onToggleMute={toggleMute}
            />
          )}
        </div>
      )}

      {phase === 'result' && result && (
        <ResultReceiptModal
          result={result}
          onRetry={() => begin(() => (result.mode === 'endless' ? engine.startEndless() : engine.startStage(result.stageId)))}
          onPrep={() => openPrep(result.stageId)}
          onNext={result.victory && result.mode === 'stage' && nextStage ? () => openPrep(nextStage.id) : null}
          onTitle={toTitle}
        />
      )}

      {bookOpen && (
        <EncyclopediaModal
          save={save}
          onClose={() => {
            sound.ui('tap');
            setBookOpen(false);
          }}
          onReset={() => {
            sound.ui('deny');
            act(() => engine.resetSave());
          }}
        />
      )}
    </div>
  );
}
