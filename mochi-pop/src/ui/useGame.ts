import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type {
  ActiveMission,
  DropPreview,
  GameEvent,
  GamePhase,
  GameState,
  MochiGameEngine,
  PersistedProfile,
  RunStats,
  SkillState,
  TierId,
} from '../shared';
import { SoundEngine } from '../audio/sound';
import { MochiRenderer } from '../render/renderer';
import { VfxEngine } from '../render/vfx';

/** Everything React needs to know; the canvas reads the engine directly. */
export interface HudState {
  phase: GamePhase;
  nextDrop: DropPreview;
  armed: boolean;
  feverGauge: number;
  feverActive: boolean;
  feverRemaining: number;
  danger: boolean;
  skills: SkillState;
  stats: RunStats;
  missions: ActiveMission[];
  profile: PersistedProfile;
}

export type Toast =
  | { id: number; kind: 'discovery'; tier: TierId }
  | { id: number; kind: 'mission'; titleJa: string; rewardStars: number };

const HUD_INTERVAL_MS = 90;
const CRANE_KEY_SPEED = 300;

function readHud(s: GameState): HudState {
  return {
    phase: s.phase,
    nextDrop: s.nextDrop,
    armed: s.currentDrop.kind === 'rainbow_star',
    feverGauge: Math.round(s.feverGauge),
    feverActive: s.feverActive,
    feverRemaining: Math.ceil(s.feverRemainingSec * 10) / 10,
    danger: s.dangerRatio > 0,
    skills: s.skills,
    stats: s.stats,
    missions: [...s.missions],
    profile: s.profile,
  };
}

export interface Game {
  hud: HudState;
  sound: SoundEngine;
  toasts: Toast[];
  dismissToast: (id: number) => void;
  isNewBest: boolean;
  /** Push engine changes made by a click into React right away. */
  sync: () => void;
  start: () => void;
  toTitle: () => void;
  setHeldDirection: (dir: number) => void;
  pokeTitle: (x: number, y: number) => void;
}

export function useGame(
  engine: MochiGameEngine,
  canvasRef: RefObject<HTMLCanvasElement | null>,
): Game {
  const [hud, setHud] = useState<HudState>(() => readHud(engine.getState()));
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [isNewBest, setIsNewBest] = useState(false);
  const sound = useMemo(() => new SoundEngine(), []);
  const vfx = useMemo(() => new VfxEngine(), []);
  const rendererRef = useRef<MochiRenderer | null>(null);
  const hudKey = useRef('');
  const heldDir = useRef(0);
  const toastId = useRef(0);

  const publish = useCallback(
    (state: GameState) => {
      const next = readHud(state);
      sound.setSettings(next.profile.muted, next.profile.bgmEnabled);
      sound.setScene({
        fever: next.feverActive && next.phase === 'playing',
        ducked: next.phase === 'paused' || next.phase === 'gameover',
      });
      const key = JSON.stringify(next);
      if (key === hudKey.current) return;
      hudKey.current = key;
      setHud(next);
    },
    [sound],
  );

  const sync = useCallback(() => publish(engine.getState()), [engine, publish]);

  const start = useCallback(() => {
    vfx.reset();
    setToasts([]);
    setIsNewBest(false);
    heldDir.current = 0;
    engine.startNewGame();
    sound.play('start');
    sync();
  }, [engine, sound, sync, vfx]);

  const toTitle = useCallback(() => {
    vfx.reset();
    setToasts([]);
    engine.returnToTitle();
    sync();
  }, [engine, sync, vfx]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const renderer = new MochiRenderer(canvas, vfx);
    rendererRef.current = renderer;

    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onMotion = (): void => {
      vfx.reducedMotion = motion.matches;
    };
    onMotion();
    motion.addEventListener('change', onMotion);

    const fit = (): void => {
      renderer.resize(canvas.clientWidth, canvas.clientHeight, window.devicePixelRatio || 1);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(canvas);
    window.addEventListener('resize', fit);

    const onVisibility = (): void => {
      sound.setHidden(document.hidden);
      if (document.hidden) {
        engine.setPaused(true);
        sync();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    const addToasts = (events: readonly GameEvent[]): void => {
      const fresh: Toast[] = [];
      for (const e of events) {
        if (e.type === 'new_discovery') fresh.push({ id: ++toastId.current, kind: 'discovery', tier: e.tier });
        if (e.type === 'mission_complete') {
          fresh.push({ id: ++toastId.current, kind: 'mission', titleJa: e.titleJa, rewardStars: e.rewardStars });
        }
        if (e.type === 'game_over') setIsNewBest(e.isNewBest);
      }
      if (fresh.length > 0) setToasts((list) => [...list, ...fresh]);
    };

    let raf = 0;
    let last = performance.now();
    let lastSync = 0;
    let clock = 0;
    let phase: GamePhase | null = null;
    const frame = (now: number): void => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      clock += dt;
      if (heldDir.current !== 0) engine.moveCraneBy(heldDir.current * CRANE_KEY_SPEED * dt);
      const events = engine.step(dt);
      const state = engine.getState();
      if (events.length > 0) {
        vfx.handleEvents(events);
        sound.handleEvents(events);
        addToasts(events);
      }
      if (state.phase !== 'paused') vfx.update(dt, state.feverActive && state.phase === 'playing');
      renderer.render(state, {
        dt,
        time: clock,
        landingY: state.phase === 'playing' ? engine.getLandingPreviewY() : 0,
      });
      if (state.phase !== phase || now - lastSync >= HUD_INTERVAL_MS) {
        phase = state.phase;
        lastSync = now;
        publish(state);
      }
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      window.removeEventListener('resize', fit);
      motion.removeEventListener('change', onMotion);
      document.removeEventListener('visibilitychange', onVisibility);
      rendererRef.current = null;
      sound.dispose();
    };
  }, [canvasRef, engine, publish, sound, sync, vfx]);

  return {
    hud,
    sound,
    toasts,
    dismissToast: useCallback((id: number) => setToasts((l) => l.filter((x) => x.id !== id)), []),
    isNewBest,
    sync,
    start,
    toTitle,
    setHeldDirection: useCallback((dir: number) => {
      heldDir.current = dir;
    }, []),
    pokeTitle: useCallback(
      (x: number, y: number) => {
        if (rendererRef.current?.pokeDemo(x, y)) sound.play('tap');
      },
      [sound],
    ),
  };
}
