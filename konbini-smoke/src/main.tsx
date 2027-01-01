import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createKonbiniEngine } from './engine';
import { App } from './ui/App';

const engine = createKonbiniEngine();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App engine={engine} />
  </StrictMode>,
);
