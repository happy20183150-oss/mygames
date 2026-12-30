import { createRoot } from 'react-dom/client';
import type { GameEngine } from '../shared/api';
import { App } from './App';

export function mountGame(container: HTMLElement, engine: GameEngine): () => void {
  const root = createRoot(container);
  let lastBattlePaint = -Infinity;
  const render = () => {
    // Canvas reads each simulation frame directly. Keep the surrounding HUD cheaper.
    if (engine.getState().phase === 'battle') {
      const now = performance.now();
      if (now - lastBattlePaint < 80 && engine.getState().battle?.speed) return;
      lastBattlePaint = now;
    } else lastBattlePaint = -Infinity;
    root.render(<App engine={engine} />);
  };
  const unsubscribe = engine.subscribe(render);
  render();
  return () => {
    unsubscribe();
    root.unmount();
  };
}
