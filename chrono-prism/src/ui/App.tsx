import { useEffect, useReducer, useRef, type CSSProperties } from 'react';
import '../styles/app.css';
import type { AppController } from '../shared/contracts';
import { TEST_IDS } from '../shared/testids';
import type { GameScreen } from '../shared/types';
import { GameplayHud } from './GameplayHud';
import { HelpModal } from './HelpModal';
import { PauseOverlay } from './PauseOverlay';
import { ResultOverlay } from './ResultOverlay';
import { SettingsModal } from './SettingsModal';
import { SongSelectOverlay } from './SongSelectOverlay';
import { TitleOverlay } from './TitleOverlay';

/** Horizontal screen fraction each layout leaves open; the renderer parks the crystal there. */
const STAGE_FOCUS: Record<GameScreen, number> = {
  title: 0.72, select: 0.435, playing: 0.5, paused: 0.5, result: 0.455,
};

export function App({ controller }: { controller: AppController }) {
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const off = controller.subscribe(refresh);
    refresh();
    return off;
  }, [controller]);

  useEffect(() => {
    controller.mountStage(host.current);
    return () => controller.mountStage(null);
  }, [controller]);

  const state = controller.getState();
  const { screen, snapshot, settingsOpen, helpOpen } = state;

  // a focused menu button would otherwise be "clicked" by gameplay SPACE presses
  useEffect(() => {
    if (screen === 'playing' && document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }, [screen]);

  const selected = state.tracks.find((t) => t.track.id === state.selectedTrackId)?.track;
  const resultTrack = state.tracks.find((t) => t.track.id === state.lastResult?.trackId)?.track;
  const palette = (screen === 'select' ? selected : screen === 'result' ? resultTrack : undefined)?.palette ?? snapshot.palette;
  const vars = { '--p': palette.primary, '--s': palette.secondary, '--a': palette.accent } as CSSProperties;

  return (
    <div className="app" data-screen={screen} style={vars}>
      <div ref={host} className="stage-host" data-testid={TEST_IDS.canvasHost} data-stage-focus={STAGE_FOCUS[screen]} />
      <div className="ui-layer" inert={settingsOpen || helpOpen}>
        {screen === 'title' && <TitleOverlay controller={controller} state={state} />}
        {screen === 'select' && <SongSelectOverlay controller={controller} state={state} />}
        {(screen === 'playing' || screen === 'paused') && <GameplayHud controller={controller} state={state} />}
        {screen === 'paused' && <PauseOverlay controller={controller} state={state} />}
        {screen === 'result' && <ResultOverlay controller={controller} state={state} />}
      </div>
      {settingsOpen && <SettingsModal controller={controller} settings={state.settings} />}
      {helpOpen && <HelpModal controller={controller} settings={state.settings} />}
      <div className="toast-region" role="status" aria-live="polite">
        {state.toastMessage && <div key={state.toastMessage} className="toast glass" data-testid={TEST_IDS.resultToast}>{state.toastMessage}</div>}
      </div>
    </div>
  );
}

export default App;
