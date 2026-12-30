import { MISSION_TEMPLATES, type ActiveMission, type TierId } from '../shared';

type Action =
  | { kind: 'skill' }
  | { kind: 'bonus'; score: number }
  | { kind: 'merge'; score: number; combo: number; created?: TierId; startedFever: boolean };

function progress(m: ActiveMission, action: Action): number {
  if (action.kind === 'skill') return m.progress + Number(m.kind === 'use_skill');
  if (m.kind === 'reach_score') return action.score;
  if (action.kind === 'bonus') return m.progress;
  switch (m.kind) {
    case 'merge_count': return m.progress + 1;
    case 'reach_combo': return Math.max(m.progress, action.combo);
    case 'create_tier': return m.progress + Number(action.created === m.targetTier);
    case 'trigger_fever': return m.progress + Number(action.startedFever);
    case 'use_skill': return m.progress;
  }
}

export class Missions {
  private cursor = 0;
  readonly active: ActiveMission[] = [];

  constructor() {
    while (this.active.length < 3) this.active.push(this.next());
  }

  private next(): ActiveMission {
    // Skip slots still active when the deck wraps back to the beginning.
    for (;;) {
      const template = MISSION_TEMPLATES[this.cursor];
      this.cursor = (this.cursor + 1) % MISSION_TEMPLATES.length;
      if (!this.active.some(m => m.id === template.id)) {
        return { ...template, progress: 0, completed: false };
      }
    }
  }

  advance(action: Action, award: (m: ActiveMission) => void) {
    this.active.forEach((m, index) => {
      m.progress = Math.min(m.target, progress(m, action));
      if (m.progress === m.target) {
        m.completed = true;
        award(m);
        this.active[index] = this.next();
      }
    });
  }
}
