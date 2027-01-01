import { useEffect, useReducer, useRef, type CSSProperties } from 'react';
import '../styles/app.css';
import type { AppController } from '../shared/contracts';
import { GameplayHud } from './GameplayHud';
import { HowToPlaySheet } from './HowToPlaySheet';
import { PauseOverlay } from './PauseOverlay';
import { ResultScreen } from './ResultScreen';
import { SettingsSheet } from './SettingsSheet';
import { SongSelectScreen } from './SongSelectScreen';
import { TitleScreen } from './TitleScreen';
import { TouchLayer } from './TouchLayer';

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
  const { screen, settingsOpen, howToPlayOpen } = state;
  const dialogOpen = settingsOpen || howToPlayOpen;

  // a focused menu button would otherwise be clicked by SPACE / ENTER during play
  useEffect(() => {
    if (screen === 'playing' && document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }, [screen]);

  const selected = state.tracks.find((t) => t.track.id === state.selectedTrackId)?.track;
  const palette = (screen === 'result' ? state.lastResult?.palette : screen === 'select' ? selected?.palette : undefined)
    ?? state.snapshot.palette;
  const vars = { '--p': palette.primary, '--s': palette.secondary, '--a': palette.accent } as CSSProperties;

  return (
    <div className="app" data-screen={screen} style={vars}>
      <div ref={host} className="stage-host" />
      {screen === 'playing' && <TouchLayer controller={controller} />}
      <div className="ui-layer" inert={dialogOpen}>
        {screen === 'title' && <TitleScreen controller={controller} />}
        {screen === 'select' && <SongSelectScreen controller={controller} state={state} />}
        {(screen === 'playing' || screen === 'paused') && <GameplayHud controller={controller} snapshot={state.snapshot} />}
        {screen === 'paused' && <PauseOverlay controller={controller} snapshot={state.snapshot} />}
        {screen === 'result' && state.lastResult && <ResultScreen controller={controller} result={state.lastResult} />}
      </div>
      {settingsOpen && <SettingsSheet controller={controller} settings={state.settings} />}
      {howToPlayOpen && <HowToPlaySheet controller={controller} />}
      <div className="toast-region" role="status" aria-live="polite">
        {state.toastMessage && <div key={state.toastMessage} className="toast">{state.toastMessage}</div>}
      </div>
    </div>
  );
}

export default App;
