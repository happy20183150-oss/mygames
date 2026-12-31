import { createRoot, type Root } from 'react-dom/client';
import type { SportEngineApi } from '../shared/api';
import type { CareerEngineApi } from '../shared/careerApi';
import { App } from './App';

const roots = new WeakMap<HTMLElement, Root>();
export function mountApp(root: HTMLElement, engine: SportEngineApi, career: CareerEngineApi): void {
  roots.get(root)?.unmount();
  const app = createRoot(root);
  roots.set(root, app);
  app.render(<App career={career} engine={engine} />);
}
