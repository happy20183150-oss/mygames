import { STAGE_BY_ID, type GameEvent, type StageId } from '../shared';
import {
  DANGER_CUTIN,
  DECOY_REACTION,
  FINISH_CUTIN,
  GADGET_CUTINS,
  HERO_BARKS,
  pickBark,
  pickSfx,
  type BarkKey,
} from '../ui/comedyCopy';
import { clamp } from './draw';
import type { KonbiniScene } from './konbiniScene';

const GOLD = '#facc15';
const RED = '#ef4444';
const PINK = '#fb7185';
const CYAN = '#38bdf8';
const GREEN = '#22c55e';

/** Translates engine events into comic pops, shakes, cut-ins and barks. */
export function playEventVfx(scene: KonbiniScene, ev: GameEvent, stageId: StageId): void {
  const seed = scene.nextSeed();
  const bark = (key: BarkKey, ms = 1900): void => {
    const hero = HERO_BARKS[key];
    // Roughly one in three reactions comes from the hero's inner monologue.
    if (hero && seed % 3 === 0) scene.say('hero', hero[seed % hero.length] ?? '', ms);
    else scene.say('clerk', pickBark(stageId, key, seed), ms);
  };

  switch (ev.type) {
    case 'door_chime':
      scene.openDoor();
      scene.pop(pickSfx('door', seed), 'door', { color: '#ffffff', size: 40 });
      scene.say('clerk', pickBark(stageId, 'enter', seed), 2600);
      break;
    case 'wave_start':
      scene.flash('#ffffff', 0.5);
      scene.focus(500);
      break;
    case 'mustache_peel_warn':
      if (scene.throttle('peel', 1100)) {
        scene.pop(pickSfx('mustacheWarn', seed), 'heroHead', { color: '#ffffff', size: 54, burst: RED });
        if (seed % 2 === 0) bark('mustache');
      }
      break;
    case 'mustache_fixed':
      scene.pop(pickSfx('mustacheFixed', seed), 'heroHead', { color: GREEN, size: 50 });
      scene.shake(5);
      scene.jolt('hero');
      break;
    case 'brother_sneeze':
      scene.pop(pickSfx('sneeze', seed), 'heroBelly', { color: CYAN, size: 62, burst: '#ffffff' });
      // Engine intensities span roughly 0.7 (steady body) to 2.0 (late endless).
      scene.shake(10 + clamp((ev.intensity - 0.7) / 1.3, 0, 1) * 10);
      scene.jolt('hero');
      bark('sneeze');
      break;
    case 'voice_crack':
      if (scene.throttle('crack', 650)) {
        scene.pop(pickSfx('crack', seed), 'heroHead', { color: PINK, size: 58, burst: '#ffffff' });
        scene.shake(6);
        if (seed % 2 === 0) bark('crack');
      }
      break;
    case 'voice_demon':
      if (scene.throttle('demon', 650)) {
        scene.pop(pickSfx('demon', seed), 'heroHead', { color: '#c084fc', size: 58 });
        scene.shake(8);
        if (seed % 2 === 0) bark('demon');
      }
      break;
    case 'voice_dandy_hit':
      if (scene.throttle('dandy', 900)) {
        scene.pop(pickSfx('dandy', seed), 'heroHead', { color: GOLD, size: 50 });
        if (seed % 2 === 0) bark('dandy');
      }
      break;
    case 'interrogation_result': {
      const o = ev.outcome;
      if (o === 'dandy') scene.pop(pickSfx('answerDandy', seed), 'heroHead', { color: GOLD, size: 60 });
      else if (o === 'safe') scene.pop(pickSfx('answerSafe', seed), 'heroHead', { color: '#ffffff', size: 42 });
      else if (o === 'bluff_win') {
        scene.pop(pickSfx('bluffWin', seed), 'center', { color: GOLD, size: 64, burst: '#1d4ed8' });
        scene.focus(700);
      } else if (o === 'timeout') scene.pop(pickSfx('timeout', seed), 'center', { color: '#cbd5e1', size: 56 });
      else {
        scene.pop(pickSfx('bluffFail', seed), 'center', { color: '#ffffff', size: 64, burst: RED });
        scene.shake(14);
      }
      if (o === 'dandy' || o === 'safe' || o === 'bluff_win') {
        scene.jolt('clerk');
        bark('answerGood');
      } else {
        scene.jolt('hero');
        bark(o === 'timeout' ? 'answerTimeout' : 'answerBad');
      }
      break;
    }
    case 'gaze_result':
      if (ev.judgment === 'perfect') {
        scene.pop(pickSfx('gazePerfect', seed), 'heroHead', { color: GOLD, size: 62, burst: '#ffffff' });
        scene.focus(420);
        bark('gazePerfect', 1400);
      } else if (ev.judgment === 'good') {
        scene.pop(pickSfx('gazeGood', seed), 'heroHead', { color: GREEN, size: 52 });
      } else {
        scene.pop(pickSfx('gazeMiss', seed), 'clerkHead', { color: '#ffffff', size: 60, burst: RED });
        scene.shake(12);
        bark('gazeMiss', 1500);
      }
      break;
    case 'touchpanel_step_hit':
      scene.pop(pickSfx('panelHit', seed), 'center', { color: GOLD, size: 60 });
      scene.shake(5);
      bark('panelHit', 1400);
      break;
    case 'touchpanel_decoy_hit':
      scene.pop(pickSfx('panelDecoy', seed), 'center', { color: '#ffffff', size: 62, burst: RED });
      scene.pop(DECOY_REACTION[ev.decoyKind], 'top', { color: GOLD, size: 40 });
      scene.shake(14);
      scene.jolt('hero');
      bark('panelDecoy');
      break;
    case 'touchpanel_dodge':
      if (scene.throttle('dodge', 420)) {
        scene.pop(pickSfx('panelDodge', seed), 'center', { color: '#ffffff', size: 36 });
      }
      break;
    case 'gadget_activated': {
      const c = GADGET_CUTINS[ev.propId];
      scene.cutIn(c, STAGE_BY_ID[stageId].accentColor2, 1250);
      scene.flourish();
      scene.say('clerk', pickBark(stageId, 'gadget', seed), 2400);
      break;
    }
    case 'suspicion_danger':
      if (scene.throttle('danger', 3500)) {
        scene.pop(DANGER_CUTIN.sfx, 'top', { color: '#c4b5fd', size: 58 });
        scene.focus(1100);
        scene.shake(12);
        scene.say('clerk', pickBark(stageId, 'danger', seed), 2300);
      }
      break;
    case 'wave_cleared':
      scene.pop(pickSfx('waveClear', seed), 'top', { color: GOLD, size: 58, burst: '#00b86b' });
      scene.flash('#fff7ae', 0.45);
      scene.say('clerk', pickBark(stageId, 'waveClear', seed), 1800);
      break;
    case 'battle_finished': {
      const c = ev.victory ? FINISH_CUTIN.win : FINISH_CUTIN.lose;
      scene.cutIn(c, ev.victory ? GOLD : RED, 2100);
      scene.shake(ev.victory ? 8 : 20);
      scene.say('clerk', pickBark(stageId, ev.victory ? 'win' : 'lose', seed), 3600);
      break;
    }
  }
}
