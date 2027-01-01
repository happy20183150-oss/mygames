import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { SynthAudioEngine } from './audio/SynthAudioEngine';
import {
  TRACK_CATALOG,
  OrbitalEngine,
  getTrackSummary,
  loadSaveData,
  recordPlayResult,
  saveSaveData,
} from './engine';
import { OrbitalRenderer } from './render/OrbitalRenderer';
import { renderConstellationCardPng } from './render/constellationCanvas';
import { DIFFICULTY_META, makeRecordKey } from './shared/constants';
import type {
  AppController,
  OrbitaDebugHandle,
  UIState,
} from './shared/contracts';
import type {
  DifficultyId,
  FlickDirection,
  GameFeedbackEvent,
  GameScreen,
  GameSettings,
  PlayResult,
  RenderMode,
  RenderSnapshot,
  SaveData,
  TrackSummary,
} from './shared/types';
import { App } from './ui/App';

declare global {
  interface Window {
    __ORBITA_DEBUG__?: OrbitaDebugHandle;
  }
}

const MAX_DT_SEC = 0.05;
const HUD_NOTIFY_INTERVAL_MS = 16;
const BINARY_KEY_WINDOW_SEC = 0.22;

const POINTER_KEYS = new Map<string, number>([
  ['KeyZ', 1001],
  ['KeyX', 1002],
  ['KeyF', 1003],
  ['KeyJ', 1004],
  ['KeyK', 1005],
  ['Enter', 1006],
]);

const SPACE_POINTER_ID = 1007;

const FLICK_KEYS = new Map<string, FlickDirection>([
  ['ArrowUp', 'up'],
  ['KeyW', 'up'],
  ['ArrowDown', 'down'],
  ['KeyS', 'down'],
  ['ArrowLeft', 'left'],
  ['KeyA', 'left'],
  ['ArrowRight', 'right'],
  ['KeyD', 'right'],
]);

function createController(): AppController {
  let save: SaveData = loadSaveData();
  const engine = new OrbitalEngine();
  const audio = new SynthAudioEngine();
  const renderer = new OrbitalRenderer();

  const tracks: TrackSummary[] = TRACK_CATALOG;
  let screen: GameScreen = 'title';
  let selectedTrackId = tracks[0].track.id;
  let selectedDifficulty: DifficultyId = 'drift';
  let settingsOpen = false;
  let howToPlayOpen = false;
  let audioUnlocked = false;
  let lastResult: PlayResult | null = null;
  let toastMessage: string | null = null;
  let toastTimer: number | null = null;
  let stageHost: HTMLElement | null = null;
  let resizeObserver: ResizeObserver | null = null;
  let rafId: number | null = null;
  let lastFrameMs = 0;
  let lastNotifyMs = 0;
  let backdropClockSec = 0;
  let lastPlayingSnapshot: RenderSnapshot | null = null;
  let activeRunAutoplayOverride: boolean | null = null;
  let pendingRenderEvents: GameFeedbackEvent[] = [];

  const heldVirtualKeys = new Map<string, number>();
  const listeners = new Set<() => void>();

  function getSelectedSummary(): TrackSummary {
    return getTrackSummary(selectedTrackId);
  }

  function getRunSettings(): GameSettings {
    if (activeRunAutoplayOverride === null) {
      return { ...save.settings };
    }
    return {
      ...save.settings,
      autoplay: activeRunAutoplayOverride,
    };
  }

  function loadSelectedChart(settingsForRun = getRunSettings()): void {
    const summary = getSelectedSummary();
    const chart = summary.charts[selectedDifficulty];
    engine.loadChart(summary.track, chart, settingsForRun);
  }

  function flushEngineEvents(): GameFeedbackEvent[] {
    const drained = engine.drainEvents();
    if (drained.length === 0) return drained;
    for (const ev of drained) {
      audio.triggerHitsound(ev);
      pendingRenderEvents.push(ev);
    }
    return drained;
  }

  function buildEffectiveSnapshot(): RenderSnapshot {
    const modeMap: Record<GameScreen, RenderMode> = {
      title: 'backdrop',
      select: 'backdrop',
      playing: 'playing',
      paused: 'paused',
      result: 'result',
    };

    if (screen === 'paused' && lastPlayingSnapshot) {
      return { ...lastPlayingSnapshot, mode: 'paused', events: [] };
    }

    const base = engine.getSnapshot();
    if (screen === 'playing') {
      const playingSnap: RenderSnapshot = { ...base, mode: 'playing', events: [] };
      lastPlayingSnapshot = playingSnap;
      return playingSnap;
    }

    const targetTrack =
      screen === 'result' && lastResult
        ? getTrackSummary(lastResult.trackId).track
        : getSelectedSummary().track;
    const targetDifficulty =
      screen === 'result' && lastResult ? lastResult.difficulty : selectedDifficulty;
    const targetLevel =
      screen === 'result' && lastResult
        ? lastResult.level
        : getSelectedSummary().charts[selectedDifficulty].stats.level;
    const beats = (backdropClockSec * targetTrack.bpm) / 60;
    const beatPhase = beats - Math.floor(beats);
    const section = targetTrack.sections[0];
    const intensity = screen === 'select' ? 0.52 : screen === 'result' ? 0.42 : 0.36;

    return {
      ...base,
      mode: modeMap[screen],
      songTimeSec: backdropClockSec,
      beatPhase,
      bpm: targetTrack.bpm,
      sectionName: section?.name ?? 'INTRO',
      sectionIntensity: intensity,
      trackId: targetTrack.id,
      trackTitle: targetTrack.title,
      difficulty: targetDifficulty,
      difficultyLabel: DIFFICULTY_META[targetDifficulty].label,
      level: targetLevel,
      palette: targetTrack.palette,
      visibleNotes: [],
      events: [],
      activeTouches: [],
      overdriveActive: false,
      overdriveRemainingSec: 0,
    };
  }

  function buildUIState(snapshot = buildEffectiveSnapshot()): UIState {
    return {
      screen,
      tracks,
      selectedTrackId,
      selectedDifficulty,
      settings: { ...save.settings },
      records: { ...save.records },
      snapshot,
      lastResult,
      settingsOpen,
      howToPlayOpen,
      audioUnlocked,
      toastMessage,
    };
  }

  loadSelectedChart();

  let currentState: UIState = buildUIState();

  function emit(snapshot?: RenderSnapshot): void {
    currentState = buildUIState(snapshot);
    lastNotifyMs = performance.now();
    listeners.forEach((fn) => fn());
  }

  function showToast(message: string): void {
    toastMessage = message;
    if (toastTimer !== null) {
      window.clearTimeout(toastTimer);
    }
    toastTimer = window.setTimeout(() => {
      toastMessage = null;
      toastTimer = null;
      emit();
    }, 2600);
    emit();
  }

  function ensureAudioUnlocked(): void {
    if (audioUnlocked) return;
    audioUnlocked = true;
    void audio.unlock();
  }

  function releaseAllVirtualKeys(): void {
    if (heldVirtualKeys.size === 0) return;
    const nowSec = audio.getSongTimeSec();
    const entries = Array.from(heldVirtualKeys.entries());
    heldVirtualKeys.clear();
    for (const [, pointerId] of entries) {
      engine.handlePointerCancel(pointerId, nowSec);
    }
    if (screen === 'playing') {
      flushEngineEvents();
    } else {
      engine.drainEvents();
    }
  }

  function syncPreviewForSelect(): void {
    if (screen !== 'select' || !audioUnlocked) return;
    const { track } = getSelectedSummary();
    audio.startPreview(track);
  }

  function finishRun(): void {
    if (screen !== 'playing' && screen !== 'paused') return;
    releaseAllVirtualKeys();
    audio.setOrbitResonance(false, 0, false);
    audio.stop();
    const key = makeRecordKey(selectedTrackId, selectedDifficulty);
    const previousBest = save.records[key];
    const result = engine.buildResult(previousBest);
    save = recordPlayResult(save, result);
    saveSaveData(save);
    lastResult = result;
    activeRunAutoplayOverride = null;
    pendingRenderEvents = [];
    engine.drainEvents();
    screen = 'result';
    emit();
  }

  function frameLoop(nowMs: number): void {
    const dtSec =
      lastFrameMs > 0
        ? Math.min(MAX_DT_SEC, Math.max(0.001, (nowMs - lastFrameMs) / 1000))
        : 1 / 60;
    lastFrameMs = nowMs;

    if (screen !== 'playing' && screen !== 'paused') {
      backdropClockSec += dtSec;
    }

    let snapshotForRender: RenderSnapshot;
    if (screen === 'playing') {
      const songTimeSec = audio.getSongTimeSec();
      engine.update(songTimeSec, dtSec);
      const drained = flushEngineEvents();
      const base = buildEffectiveSnapshot();
      audio.setOrbitResonance(
        base.comet.isOrbiting,
        base.comet.orbitProgress,
        base.overdriveActive,
      );

      if (engine.isFailed() || engine.isFinished()) {
        finishRun();
        snapshotForRender = buildEffectiveSnapshot();
      } else {
        const eventsForFrame =
          pendingRenderEvents.length > 0 ? pendingRenderEvents.splice(0) : [];
        snapshotForRender = { ...base, events: eventsForFrame };
        if (
          nowMs - lastNotifyMs >= HUD_NOTIFY_INTERVAL_MS ||
          drained.length > 0 ||
          eventsForFrame.length > 0
        ) {
          emit(base);
        }
      }
    } else {
      audio.setOrbitResonance(false, 0, false);
      snapshotForRender = buildEffectiveSnapshot();
    }

    const reactive = audio.sampleReactiveFrame();
    renderer.render(snapshotForRender, reactive, dtSec);
    rafId = window.requestAnimationFrame(frameLoop);
  }

  function startLoop(): void {
    if (rafId !== null) return;
    lastFrameMs = performance.now();
    rafId = window.requestAnimationFrame(frameLoop);
  }

  function stopLoop(): void {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function resizeStage(): void {
    if (!stageHost) return;
    const rect = stageHost.getBoundingClientRect();
    const width = Math.max(1, Math.floor(rect.width || window.innerWidth));
    const height = Math.max(1, Math.floor(rect.height || window.innerHeight));
    renderer.resize(width, height);
  }

  function notifyInputResult(): void {
    const drained = flushEngineEvents();
    if (screen !== 'playing') return;
    const base = buildEffectiveSnapshot();
    audio.setOrbitResonance(
      base.comet.isOrbiting,
      base.comet.orbitProgress,
      base.overdriveActive,
    );
    if (drained.length > 0) {
      emit(base);
    }
  }

  function findNextUpcomingNote() {
    const effectiveTime = audio.getSongTimeSec() - save.settings.audioOffsetMs / 1000;
    const visible = engine.getSnapshot().visibleNotes;
    const upcoming = visible
      .filter((v) => v.state === 'upcoming')
      .sort((a, b) => a.note.timeSec - b.note.timeSec);
    if (upcoming.length > 0) {
      const n = upcoming[0].note;
      return {
        id: n.id,
        kind: n.kind,
        state: upcoming[0].state,
        timeSec: n.timeSec,
        endTimeSec: n.endTimeSec,
        flickDir: n.flickDir,
      };
    }

    const chart = getSelectedSummary().charts[selectedDifficulty];
    const next = chart.notes.find((n) => n.timeSec >= effectiveTime - 0.165);
    if (!next) return null;
    return {
      id: next.id,
      kind: next.kind,
      state: 'upcoming' as const,
      timeSec: next.timeSec,
      endTimeSec: next.endTimeSec,
      flickDir: next.flickDir,
    };
  }

  function shouldTriggerBinaryForSpace(songTimeSec: number): boolean {
    const effectiveTime = songTimeSec - save.settings.audioOffsetMs / 1000;
    const visible = engine.getSnapshot().visibleNotes;
    return visible.some(
      (v) =>
        v.state === 'upcoming' &&
        v.note.kind === 'binary' &&
        Math.abs(v.note.timeSec - effectiveTime) <= BINARY_KEY_WINDOW_SEC,
    );
  }

  function onKeyDown(e: KeyboardEvent): void {
    const target = e.target;
    if (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement
    ) {
      return;
    }
    if (settingsOpen || howToPlayOpen) return;

    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (e.repeat) return;
      if (screen === 'playing') {
        e.preventDefault();
        controller.pauseGame();
        return;
      }
      if (screen === 'paused') {
        e.preventDefault();
        controller.resumeGame();
        return;
      }
    }

    if (screen !== 'playing') return;

    const flickDir = FLICK_KEYS.get(e.code);
    if (flickDir) {
      e.preventDefault();
      if (e.repeat) return;
      ensureAudioUnlocked();
      engine.handleDirectionalFlick(flickDir, audio.getSongTimeSec());
      notifyInputResult();
      return;
    }

    if (e.code === 'Space') {
      e.preventDefault();
      if (e.repeat) return;
      ensureAudioUnlocked();
      const t = audio.getSongTimeSec();
      if (shouldTriggerBinaryForSpace(t)) {
        engine.handleBinaryTrigger(t);
        notifyInputResult();
      } else {
        heldVirtualKeys.set('Space', SPACE_POINTER_ID);
        engine.handlePointerDown({
          pointerId: SPACE_POINTER_ID,
          clientX: window.innerWidth * 0.5,
          clientY: window.innerHeight * 0.7,
          normX: 0.5,
          normY: 0.7,
          songTimeSec: t,
        });
        notifyInputResult();
      }
      return;
    }

    const pointerId = POINTER_KEYS.get(e.code);
    if (pointerId !== undefined) {
      e.preventDefault();
      if (e.repeat) return;
      ensureAudioUnlocked();
      heldVirtualKeys.set(e.code, pointerId);
      engine.handlePointerDown({
        pointerId,
        clientX: window.innerWidth * 0.5,
        clientY: window.innerHeight * 0.7,
        normX: 0.5,
        normY: 0.7,
        songTimeSec: audio.getSongTimeSec(),
      });
      notifyInputResult();
    }
  }

  function onKeyUp(e: KeyboardEvent): void {
    const pointerId = heldVirtualKeys.get(e.code);
    if (pointerId === undefined) return;
    heldVirtualKeys.delete(e.code);
    if (screen !== 'playing') {
      engine.handlePointerCancel(pointerId, audio.getSongTimeSec());
      engine.drainEvents();
      return;
    }
    e.preventDefault();
    engine.handlePointerUp({
      pointerId,
      clientX: window.innerWidth * 0.5,
      clientY: window.innerHeight * 0.7,
      normX: 0.5,
      normY: 0.7,
      songTimeSec: audio.getSongTimeSec(),
    });
    notifyInputResult();
  }

  function onWindowBlur(): void {
    releaseAllVirtualKeys();
    if (screen === 'playing') {
      controller.pauseGame();
    }
  }

  function onVisibilityChange(): void {
    if (document.hidden && screen === 'playing') {
      releaseAllVirtualKeys();
      controller.pauseGame();
    }
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onWindowBlur);
  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('resize', resizeStage);

  renderer.setMotionFx(save.settings.motionFx);
  audio.setVolumes(save.settings.musicVolume, save.settings.hitsoundVolume);

  const controller: AppController = {
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    getState(): UIState {
      return currentState;
    },

    mountStage(container: HTMLElement | null): void {
      if (resizeObserver) {
        resizeObserver.disconnect();
        resizeObserver = null;
      }
      if (!container) {
        stageHost = null;
        stopLoop();
        return;
      }
      stageHost = container;
      renderer.mount(container);
      renderer.setMotionFx(save.settings.motionFx);
      resizeStage();
      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(() => resizeStage());
        resizeObserver.observe(container);
      }
      emit();
      startLoop();
    },

    goToTitle(): void {
      ensureAudioUnlocked();
      releaseAllVirtualKeys();
      audio.setOrbitResonance(false, 0, false);
      audio.stopPreview();
      audio.stop();
      pendingRenderEvents = [];
      activeRunAutoplayOverride = null;
      screen = 'title';
      loadSelectedChart();
      emit();
    },

    goToSelect(): void {
      ensureAudioUnlocked();
      releaseAllVirtualKeys();
      audio.setOrbitResonance(false, 0, false);
      audio.stop();
      pendingRenderEvents = [];
      activeRunAutoplayOverride = null;
      screen = 'select';
      loadSelectedChart();
      syncPreviewForSelect();
      emit();
    },

    selectTrack(trackId: string): void {
      const match = tracks.find((item) => item.track.id === trackId);
      if (!match) return;
      ensureAudioUnlocked();
      selectedTrackId = match.track.id;
      loadSelectedChart();
      syncPreviewForSelect();
      emit();
    },

    selectDifficulty(difficulty: DifficultyId): void {
      ensureAudioUnlocked();
      selectedDifficulty = difficulty;
      loadSelectedChart();
      emit();
    },

    startGame(overrides): void {
      ensureAudioUnlocked();
      releaseAllVirtualKeys();
      audio.setOrbitResonance(false, 0, false);
      audio.stopPreview();
      audio.stop();

      if (overrides?.trackId && tracks.some((item) => item.track.id === overrides.trackId)) {
        selectedTrackId = overrides.trackId;
      }
      if (overrides?.difficulty) {
        selectedDifficulty = overrides.difficulty;
      }
      activeRunAutoplayOverride =
        typeof overrides?.autoplay === 'boolean' ? overrides.autoplay : null;

      const summary = getSelectedSummary();
      const chart = summary.charts[selectedDifficulty];
      const runSettings = getRunSettings();
      engine.loadChart(summary.track, chart, runSettings);
      engine.start();
      pendingRenderEvents = [];
      engine.drainEvents();
      lastPlayingSnapshot = null;
      audio.setVolumes(runSettings.musicVolume, runSettings.hitsoundVolume);
      audio.startTrack(summary.track, runSettings.playbackRate, 0);
      screen = 'playing';
      emit();
    },

    pauseGame(): void {
      if (screen !== 'playing') return;
      releaseAllVirtualKeys();
      audio.setOrbitResonance(false, 0, false);
      audio.pause();
      screen = 'paused';
      emit();
    },

    resumeGame(): void {
      if (screen !== 'paused') return;
      ensureAudioUnlocked();
      audio.resume();
      screen = 'playing';
      emit();
    },

    restartGame(): void {
      const keepAutoplay =
        lastResult?.isAutoplay && screen === 'result' && activeRunAutoplayOverride === null
          ? save.settings.autoplay
          : activeRunAutoplayOverride;
      controller.startGame({
        trackId: selectedTrackId,
        difficulty: selectedDifficulty,
        autoplay: keepAutoplay === null ? undefined : keepAutoplay,
      });
    },

    quitToSelect(): void {
      releaseAllVirtualKeys();
      audio.setOrbitResonance(false, 0, false);
      audio.stop();
      pendingRenderEvents = [];
      activeRunAutoplayOverride = null;
      screen = 'select';
      loadSelectedChart();
      syncPreviewForSelect();
      emit();
    },

    updateSettings(partial: Partial<GameSettings>): void {
      const nextSettings: GameSettings = {
        ...save.settings,
        ...partial,
      };
      save = { ...save, settings: nextSettings };
      saveSaveData(save);
      audio.setVolumes(nextSettings.musicVolume, nextSettings.hitsoundVolume);
      renderer.setMotionFx(nextSettings.motionFx);
      const enginePatch =
        activeRunAutoplayOverride !== null && partial.autoplay === undefined
          ? { ...partial, autoplay: activeRunAutoplayOverride }
          : partial;
      engine.updateSettings(enginePatch);
      emit();
    },

    openSettings(): void {
      ensureAudioUnlocked();
      if (screen === 'playing') {
        controller.pauseGame();
      }
      settingsOpen = true;
      emit();
    },

    closeSettings(): void {
      settingsOpen = false;
      emit();
    },

    openHowToPlay(): void {
      ensureAudioUnlocked();
      if (screen === 'playing') {
        controller.pauseGame();
      }
      howToPlayOpen = true;
      emit();
    },

    closeHowToPlay(): void {
      howToPlayOpen = false;
      emit();
    },

    playCalibrationPulse(): void {
      ensureAudioUnlocked();
      audio.playMetronomeTick();
    },

    onStagePointerDown(
      pointerId: number,
      clientX: number,
      clientY: number,
      normX: number,
      normY: number,
    ): void {
      if (screen !== 'playing') return;
      ensureAudioUnlocked();
      engine.handlePointerDown({
        pointerId,
        clientX,
        clientY,
        normX,
        normY,
        songTimeSec: audio.getSongTimeSec(),
      });
      notifyInputResult();
    },

    onStagePointerMove(
      pointerId: number,
      clientX: number,
      clientY: number,
      normX: number,
      normY: number,
    ): void {
      if (screen !== 'playing') return;
      engine.handlePointerMove({
        pointerId,
        clientX,
        clientY,
        normX,
        normY,
        songTimeSec: audio.getSongTimeSec(),
      });
      notifyInputResult();
    },

    onStagePointerUp(
      pointerId: number,
      clientX: number,
      clientY: number,
      normX: number,
      normY: number,
    ): void {
      if (screen !== 'playing') return;
      engine.handlePointerUp({
        pointerId,
        clientX,
        clientY,
        normX,
        normY,
        songTimeSec: audio.getSongTimeSec(),
      });
      notifyInputResult();
    },

    onStagePointerCancel(pointerId: number): void {
      engine.handlePointerCancel(pointerId, audio.getSongTimeSec());
      if (screen === 'playing') {
        notifyInputResult();
      } else {
        engine.drainEvents();
      }
    },

    async exportConstellationPng(): Promise<string | null> {
      if (!lastResult) return null;
      try {
        const dataUrl = await renderConstellationCardPng(lastResult);
        const link = document.createElement('a');
        link.href = dataUrl;
        const safeTrack = lastResult.trackId.replace(/[^a-z0-9-_]/gi, '_');
        link.download = `orbita-${safeTrack}-${lastResult.difficulty}-${lastResult.grade}.png`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        showToast('星座カードを保存しました');
        return dataUrl;
      } catch {
        showToast('画像の保存に失敗しました');
        return null;
      }
    },

    async copyShareText(): Promise<boolean> {
      if (!lastResult) return false;
      const tags: string[] = [];
      if (lastResult.isAllPrism) tags.push('ALL PRISM');
      else if (lastResult.isFullCombo) tags.push('FULL COMBO');
      if (lastResult.isAutoplay) tags.push('AUTOPLAY');
      const suffix = tags.length > 0 ? ` [${tags.join(' / ')}]` : '';
      const text = [
        `ORBITA // 星弦スリング`,
        `${lastResult.trackTitle} [${lastResult.difficultyLabel} Lv.${lastResult.level}]`,
        `RANK ${lastResult.grade} | ${lastResult.score.toLocaleString('en-US')} | ${lastResult.accuracy.toFixed(2)}%${suffix}`,
        `MAX COMBO ${lastResult.maxCombo}/${lastResult.totalJudgments}`,
        `#ORBITA #星弦スリング #音ゲー`,
      ].join('\n');

      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
        } else {
          const area = document.createElement('textarea');
          area.value = text;
          area.setAttribute('readonly', '');
          area.style.position = 'fixed';
          area.style.opacity = '0';
          document.body.appendChild(area);
          area.select();
          document.execCommand('copy');
          area.remove();
        }
        showToast('シェア文をコピーしました');
        return true;
      } catch {
        showToast('コピーに失敗しました');
        return false;
      }
    },

    showToast,
  };

  window.__ORBITA_DEBUG__ = {
    getScreen: () => screen,
    getSongTimeSec: () => (screen === 'playing' ? audio.getSongTimeSec() : backdropClockSec),
    getDurationSec: () => getSelectedSummary().track.durationSec,
    getScore: () => currentState.snapshot.score,
    getCombo: () => currentState.snapshot.combo,
    getAccuracy: () => currentState.snapshot.accuracy,
    getGrade: () => currentState.snapshot.grade,
    getSelectedTrackId: () => selectedTrackId,
    getSelectedDifficulty: () => selectedDifficulty,
    getCounts: () => ({ ...currentState.snapshot.counts }),
    getCometState: () => ({ ...currentState.snapshot.comet }),
    getNextUpcomingNote: findNextUpcomingNote,
    getActiveOrbitNote: () => {
      const orbiting = engine
        .getSnapshot()
        .visibleNotes.find((v) => v.state === 'orbiting');
      if (!orbiting) return null;
      return {
        id: orbiting.note.id,
        timeSec: orbiting.note.timeSec,
        endTimeSec: orbiting.note.endTimeSec,
        activeHold: orbiting.activeHold,
        releaseProgress: orbiting.releaseProgress,
      };
    },
    finishCurrentRunForTest: () => finishRun(),
  };

  return controller;
}

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found');
}

const controller = createController();
createRoot(rootEl).render(
  <StrictMode>
    <App controller={controller} />
  </StrictMode>,
);
