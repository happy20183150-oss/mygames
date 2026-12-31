import './styles/app.css';
import { createCareerEngine } from './engine/career/createCareerEngine';
import { createSportEngine } from './engine/createSportEngine';
import { CAREER_STORAGE_KEY } from './shared/careerApi';
import { SHOWCASE_SCENARIOS } from './shared/presets';
import { mountApp } from './ui/mountApp';

const root = document.getElementById('root');
if (!root) {
  throw new Error('#root element was not found.');
}

let savedCareer: string | undefined;
try {
  savedCareer = window.localStorage.getItem(CAREER_STORAGE_KEY) ?? undefined;
} catch {
  savedCareer = undefined;
}

const engine = createSportEngine(SHOWCASE_SCENARIOS[0].config);
const career = createCareerEngine(engine, savedCareer);

let saveTimer: number | null = null;
career.subscribe(() => {
  if (saveTimer !== null) window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    saveTimer = null;
    try {
      window.localStorage.setItem(CAREER_STORAGE_KEY, career.exportSave());
    } catch {
      // Ignore storage quota errors in restricted environments.
    }
  }, 150);
});

mountApp(root, engine, career);
