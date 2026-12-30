import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { SynthAudioEngine } from './audio/SynthAudioEngine';
import {
  TRACK_CATALOG,
  RhythmEngine,
  getTrackSummary,
  loadSaveData,
  recordPlayResult,
  saveSaveData,
} from './engine';
import { PrismRenderer } from './render/PrismRenderer';
import {
  ALL_CHANNELS,
  DEFAULT_KEY_BINDINGS,
  DIFFICULTY_META,
  makeRecordKey,
} from './shared/constants';
import type {
  AppController,
  ChronoPrismDebugHandle,
  UIState,
} from './shared/contracts';
import type {
  DifficultyId,
  GameScreen,
  GameSettings,
  InputChannel,
  PlayResult,
  RenderMode,
  RenderSnapshot,
  SaveData,
  TrackSummary,
} from './shared/types';
import { App } from './ui/App';
import { renderResultCardPng } from './ui/resultCardCanvas';

declare global {
  interface Window {
    __CHRONO_PRISM_DEBUG__?: ChronoPrismDebugHandle;
  }
}

const MAX_DT_SEC = 0.05;
const HUD_NOTIFY_INTERVAL_MS = 16;

function createController(): AppController {
  let save: SaveData = loadSaveData();
  const engine = new RhythmEngine();
  const audio = new SynthAudioEngine();
  const renderer = new PrismRenderer();

  const tracks: TrackSummary[] = TRACK_CATALOG;
  let screen: GameScreen = 'title';
  let selectedTrackId = tracks[0].track.id;
  let selectedDifficulty: DifficultyId = 'drift';
  let settingsOpen = false;
  let helpOpen = false;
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

  const heldChannels = new Set<InputChannel>();
  const listeners = new Set<() => void>();

  function getSelectedSummary(): TrackSummary {
    return getTrackSummary(selectedTrackId) ?? tracks[0];
  }

  function getRunSettings(): GameSettings {
    if (activeRunAutoplayOverride === null) {
      return { ...save.settings, keyBindings: { ...save.settings.keyBindings } };
    }
    return {
      ...save.settings,
      autoplay: activeRunAutoplayOverride,
      keyBindings: { ...save.settings.keyBindings },
    };
  }

  function loadSelectedChart(settingsForRun = getRunSettings()): void {
    const summary = getSelectedSummary();
    const chart = summary.charts[selectedDifficulty];
    engine.loadChart(summary.track, chart, settingsForRun);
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
      lastPlayingSnapshot = base;
      return { ...base, mode: 'playing' };
    }

    const targetTrack =
      screen === 'result' && lastResult
        ? (getTrackSummary(lastResult.trackId)?.track ?? getSelectedSummary().track)
        : getSelectedSummary().track;
    const beats = (backdropClockSec * targetTrack.bpm) / 60;
    const beatPhase = beats - Math.floor(beats);
    const section = targetTrack.sections[0];
    const intensity = screen === 'select' ? 0.52 : screen === 'result' ? 0.42 : 0.35;

    return {
      ...base,
      mode: modeMap[screen],
      songTimeSec: backdropClockSec,
      beatPhase,
      bpm: targetTrack.bpm,
      sectionName: section?.name ?? 'INTRO',
      sectionIntensity: intensity,
      palette: targetTrack.palette,
      visibleNotes: [],
      events: [],
      overdriveActive: false,
      cameraTarget: { tiltRad: 0, rollRad: 0, zoomOffset: 0, warpIntensity: 0 },
      trackTitle: targetTrack.title,
      difficultyLabel: DIFFICULTY_META[selectedDifficulty].label,
      level: getSelectedSummary().charts[selectedDifficulty].stats.level,
    };
  }

  loadSelectedChart();

  let currentState: UIState = {
    screen,
    tracks,
    selectedTrackId,
    selectedDifficulty,
    settings: { ...save.settings, keyBindings: { ...save.settings.keyBindings } },
    records: { ...save.records },
    snapshot: buildEffectiveSnapshot(),
    lastResult,
    rendererBackend: renderer.getRendererBackend(),
    settingsOpen,
    helpOpen,
    audioUnlocked,
    toastMessage,
  };

  function emit(): void {
    currentState = {
      screen,
      tracks,
      selectedTrackId,
      selectedDifficulty,
      settings: { ...save.settings, keyBindings: { ...save.settings.keyBindings } },
      records: { ...save.records },
      snapshot: buildEffectiveSnapshot(),
      lastResult,
      rendererBackend: renderer.getRendererBackend(),
      settingsOpen,
      helpOpen,
      audioUnlocked,
      toastMessage,
    };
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

  function releaseAllChannels(): void {
    if (heldChannels.size === 0) return;
    const nowSec = audio.getSongTimeSec();
    for (const channel of Array.from(heldChannels)) {
      heldChannels.delete(channel);
      if (screen === 'playing') {
        engine.handleInputUp(channel, nowSec);
      }
    }
  }

  function syncPreviewForSelect(): void {
    if (screen !== 'select' || !audioUnlocked) return;
    const { track } = getSelectedSummary();
    audio.startPreview(track);
  }

  function finishRun(): void {
    if (screen !== 'playing' && screen !== 'paused') return;
    releaseAllChannels();
    audio.stop();
    const key = makeRecordKey(selectedTrackId, selectedDifficulty);
    const previousBest = save.records[key];
    const result = engine.buildResult(previousBest);
    save = recordPlayResult(save, result);
    saveSaveData(save);
    lastResult = result;
    activeRunAutoplayOverride = null;
    screen = 'result';
    emit();
  }

  function frameLoop(nowMs: number): void {
    const dtSec = lastFrameMs > 0 ? Math.min(MAX_DT_SEC, Math.max(0.001, (nowMs - lastFrameMs) / 1000)) : 1 / 60;
    lastFrameMs = nowMs;

    if (screen !== 'playing' && screen !== 'paused') {
      backdropClockSec += dtSec;
    }

    let snapshot: RenderSnapshot;
    if (screen === 'playing') {
      const songTimeSec = audio.getSongTimeSec();
      engine.update(songTimeSec, dtSec);
      snapshot = buildEffectiveSnapshot();
      for (const ev of snapshot.events) {
        audio.triggerHitsound(ev);
      }
      if (engine.isFailed() || engine.isFinished()) {
        finishRun();
        snapshot = buildEffectiveSnapshot();
      } else if (nowMs - lastNotifyMs >= HUD_NOTIFY_INTERVAL_MS || snapshot.events.length > 0) {
        currentState = {
          screen,
          tracks,
          selectedTrackId,
          selectedDifficulty,
          settings: { ...save.settings, keyBindings: { ...save.settings.keyBindings } },
          records: { ...save.records },
          snapshot,
          lastResult,
          rendererBackend: renderer.getRendererBackend(),
          settingsOpen,
          helpOpen,
          audioUnlocked,
          toastMessage,
        };
        lastNotifyMs = nowMs;
        listeners.forEach((fn) => fn());
      }
    } else {
      snapshot = buildEffectiveSnapshot();
    }

    const reactive = audio.sampleReactiveFrame();
    renderer.render(snapshot, reactive, dtSec);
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

  function findChannelForCode(code: string): InputChannel | null {
    const bindings = save.settings.keyBindings;
    for (const channel of ALL_CHANNELS) {
      if (bindings[channel] === code) return channel;
    }
    return null;
  }

  function triggerChannelInput(channel: InputChannel, isDown: boolean): void {
    if (screen !== 'playing') return;
    ensureAudioUnlocked();
    const songTimeSec = audio.getSongTimeSec();
    if (isDown) {
      heldChannels.add(channel);
      engine.handleInputDown(channel, songTimeSec);
    } else {
      heldChannels.delete(channel);
      engine.handleInputUp(channel, songTimeSec);
    }
    // Immediate visual/HUD responsiveness on manual press
    const snapshot = buildEffectiveSnapshot();
    for (const ev of snapshot.events) {
      audio.triggerHitsound(ev);
    }
    currentState = {
      screen,
      tracks,
      selectedTrackId,
      selectedDifficulty,
      settings: { ...save.settings, keyBindings: { ...save.settings.keyBindings } },
      records: { ...save.records },
      snapshot,
      lastResult,
      rendererBackend: renderer.getRendererBackend(),
      settingsOpen,
      helpOpen,
      audioUnlocked,
      toastMessage,
    };
    lastNotifyMs = performance.now();
    listeners.forEach((fn) => fn());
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
    if (settingsOpen || helpOpen) return;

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
    if (
      e.code === 'Space' ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight'
    ) {
      e.preventDefault();
    }
    if (e.repeat) return;

    const channel = findChannelForCode(e.code);
    if (!channel) return;
    e.preventDefault();
    triggerChannelInput(channel, true);
  }

  function onKeyUp(e: KeyboardEvent): void {
    if (settingsOpen || helpOpen) return;
    if (screen !== 'playing') return;
    const channel = findChannelForCode(e.code);
    if (!channel) return;
    e.preventDefault();
    triggerChannelInput(channel, false);
  }

  function onWindowBlur(): void {
    releaseAllChannels();
    if (screen === 'playing') {
      controller.pauseGame();
    }
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onWindowBlur);
  window.addEventListener('resize', resizeStage);

  renderer.setCameraFx(save.settings.cameraFx);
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
      renderer.setCameraFx(save.settings.cameraFx);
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
      releaseAllChannels();
      audio.stopPreview();
      audio.stop();
      activeRunAutoplayOverride = null;
      screen = 'title';
      loadSelectedChart();
      emit();
    },

    goToSelect(): void {
      ensureAudioUnlocked();
      releaseAllChannels();
      audio.stop();
      activeRunAutoplayOverride = null;
      screen = 'select';
      loadSelectedChart();
      syncPreviewForSelect();
      emit();
    },

    selectTrack(trackId: string): void {
      if (!getTrackSummary(trackId)) return;
      ensureAudioUnlocked();
      selectedTrackId = trackId;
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
      releaseAllChannels();
      audio.stopPreview();
      audio.stop();

      if (overrides?.trackId && getTrackSummary(overrides.trackId)) {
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
      lastPlayingSnapshot = null;
      audio.setVolumes(runSettings.musicVolume, runSettings.hitsoundVolume);
      audio.startTrack(summary.track, runSettings.playbackRate, 0);
      screen = 'playing';
      emit();
    },

    pauseGame(): void {
      if (screen !== 'playing') return;
      releaseAllChannels();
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
      releaseAllChannels();
      audio.stop();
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
        keyBindings: partial.keyBindings
          ? { ...save.settings.keyBindings, ...partial.keyBindings }
          : { ...save.settings.keyBindings },
      };
      save = { ...save, settings: nextSettings };
      saveSaveData(save);
      audio.setVolumes(nextSettings.musicVolume, nextSettings.hitsoundVolume);
      renderer.setCameraFx(nextSettings.cameraFx);
      const enginePatch =
        activeRunAutoplayOverride !== null && partial.autoplay === undefined
          ? { ...partial, autoplay: activeRunAutoplayOverride }
          : partial;
      engine.updateSettings(enginePatch);
      emit();
    },

    resetKeyBindings(): void {
      controller.updateSettings({ keyBindings: { ...DEFAULT_KEY_BINDINGS } });
      showToast('KEY BINDINGS RESET');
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

    openHelp(): void {
      ensureAudioUnlocked();
      if (screen === 'playing') {
        controller.pauseGame();
      }
      helpOpen = true;
      emit();
    },

    closeHelp(): void {
      helpOpen = false;
      emit();
    },

    playCalibrationPulse(): void {
      ensureAudioUnlocked();
      audio.playMetronomeTick();
    },

    triggerChannelInput,

    async exportResultCardPng(): Promise<string | null> {
      if (!lastResult) return null;
      try {
        const track = getTrackSummary(lastResult.trackId)?.track;
        const dataUrl = await renderResultCardPng(lastResult, track?.palette);
        const link = document.createElement('a');
        link.href = dataUrl;
        const safeTrack = lastResult.trackId.replace(/[^a-z0-9-_]/gi, '_');
        link.download = `chrono-prism-${safeTrack}-${lastResult.difficulty}-${lastResult.grade}.png`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        showToast('PLAY CARD (.PNG) SAVED!');
        return dataUrl;
      } catch {
        showToast('EXPORT FAILED');
        return null;
      }
    },

    async copyShareText(): Promise<boolean> {
      if (!lastResult) return false;
      const tags: string[] = [];
      if (lastResult.isAllPerfect) tags.push('ALL PERFECT');
      else if (lastResult.isFullCombo) tags.push('FULL COMBO');
      if (lastResult.isAutoplay) tags.push('AUTOPLAY');
      const suffix = tags.length > 0 ? ` [${tags.join(' / ')}]` : '';
      const text = [
        `CHRONO PRISM // OVERDRIVE`,
        `${lastResult.trackTitle} [${lastResult.difficultyLabel} Lv.${lastResult.level}]`,
        `RANK ${lastResult.grade} | ${lastResult.score.toLocaleString('en-US')} | ${lastResult.accuracy.toFixed(2)}%${suffix}`,
        `MAX COMBO ${lastResult.maxCombo}/${lastResult.totalNotes}`,
        `#ChronoPrism #音ゲー #個人開発`,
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
        showToast('X POST TEXT COPIED!');
        return true;
      } catch {
        showToast('COPY FAILED');
        return false;
      }
    },

    showToast,
  };

  window.__CHRONO_PRISM_DEBUG__ = {
    getScreen: () => screen,
    getBackend: () => renderer.getRendererBackend(),
    getSongTimeSec: () => (screen === 'playing' ? audio.getSongTimeSec() : backdropClockSec),
    getDurationSec: () => getSelectedSummary().track.durationSec,
    getScore: () => currentState.snapshot.score,
    getCombo: () => currentState.snapshot.combo,
    getAccuracy: () => currentState.snapshot.accuracy,
    getGrade: () => currentState.snapshot.grade,
    getSelectedTrackId: () => selectedTrackId,
    getSelectedDifficulty: () => selectedDifficulty,
    getVisibleNoteCount: () => currentState.snapshot.visibleNotes.length,
    getActiveChannels: () => ({ ...currentState.snapshot.activeChannels }),
    getNextUpcomingNote: () => {
      const next = currentState.snapshot.visibleNotes.find(
        (n) => n.state === 'upcoming' && n.headProgress >= 0.45 && n.headProgress <= 1.12,
      );
      if (!next) return null;
      return {
        channel: next.channel,
        kind: next.kind,
        headProgress: next.headProgress,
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
