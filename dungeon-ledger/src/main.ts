import './styles/app.css';
import { createGameEngine } from './engine/createGameEngine';
import { STORAGE_KEY } from './shared/api';
import { mountGame } from './ui/mountGame';

let saved: string | null = null;
try {
  saved = window.localStorage.getItem(STORAGE_KEY);
} catch {
  saved = null;
}

const root = document.getElementById('root');
if (!root) {
  throw new Error('#root element was not found.');
}

const engine = createGameEngine(saved ?? undefined);
mountGame(root, engine);
