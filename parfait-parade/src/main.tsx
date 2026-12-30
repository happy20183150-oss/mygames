import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createGameEngine } from './engine';
import type { DebugTriggerAction, GameEngineAPI } from './shared';
import { App } from './ui/App';

declare global {
  interface Window {
    __PARFAIT_DEBUG__?: {
      getSnapshot: GameEngineAPI['getSnapshot'];
      trigger: (action: DebugTriggerAction) => void;
      step: (dtSec: number) => void;
      engine: GameEngineAPI;
    };
  }
}

const engine = createGameEngine();

window.__PARFAIT_DEBUG__ = {
  getSnapshot: () => engine.getSnapshot(),
  trigger: (action) => engine.debugTrigger?.(action),
  step: (dtSec) => engine.step(dtSec),
  engine,
};

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found');
}

createRoot(rootEl).render(
  <StrictMode>
    <App engine={engine} />
  </StrictMode>,
);
