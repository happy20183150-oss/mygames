import { STAGE_BY_ID } from '../shared/catalog';
import type { BattleState, EndingId, RankGrade, ReceiptItem, ResultSummary, SaveData } from '../shared/types';
import type { Run } from './battle';
import { GRADES } from './storage';

export function rankBattle(b: BattleState, victory: boolean): RankGrade {
  if (!victory) return 'F';
  const points = b.score / b.totalWaves;
  const faults = Object.values(b.mistakeCounts).reduce((sum, count) => sum + count, 0);
  if (b.suspicion <= 15 && !faults && b.maxCombo > b.totalWaves && points >= 650) return 'SSS';
  if (b.suspicion <= 25 && b.maxCombo >= b.totalWaves && points >= 525) return 'SS';
  if (b.suspicion <= 40 && b.maxCombo >= 3 && points >= 450) return 'S';
  if (b.suspicion <= 55 && points >= 350) return 'A';
  if (b.suspicion <= 75 && points >= 250) return 'B';
  return 'C';
}

function ending(run: Run, rank: RankGrade): EndingId {
  const { battle: b, loadout, stats } = run;
  const game = b.activeMinigame;
  if (rank === 'F') {
    if (run.momCalled) return 'fail-mom';
    const m = b.mistakeCounts;
    const worst = Math.max(...Object.values(m));
    const balanceEnding = run.peelRisk ? 'fail-mustache' : 'fail-stack-collapse';
    // Repeated balance failures win ties even if suspicion peaks in a later wave.
    if (m.balance >= 2 && m.balance === worst) return balanceEnding;
    if (b.elapsedMs - run.storeStart >= 42000) return 'fail-mom';
    if (game?.kind === 'balance') return balanceEnding;
    if (game?.kind === 'voice') return 'fail-voice-crack';
    if (game?.kind === 'interrogation') return 'fail-interrogation';
    if (game?.kind === 'touchpanel') return 'fail-touchpanel';
    // Gaze has no dedicated ending. Prefer the dominant disguise flaw, then sweat.
    if (worst > 0) {
      if (m.balance === worst) return balanceEnding;
      if (m.voice === worst) return 'fail-voice-crack';
      if (m.touchpanel === worst) return 'fail-touchpanel';
      if (m.interrogation === worst) return 'fail-interrogation';
    }
    if (b.sweat >= 92) return 'fail-sweat';
    return 'fail-interrogation';
  }
  if (rank === 'SSS' && b.suspicion <= 15) return 'win-perfect';
  if (b.stageId === 'stage-5') return 'win-boss-clear';
  const synergy = stats.activeSynergyId;
  if (synergy === 'synergy-suspicious' || synergy === 'synergy-century-end' ||
      loadout.head === 'cardboard-dandy' || loadout.body === 'muscle-balloon') return 'win-suspicious-legend';
  if (b.dandyMeter >= 65) return 'win-dandy';
  return 'win-cocoa';
}

function receipt(run: Run, victory: boolean): ReceiptItem[] {
  const b = run.battle;
  const stage = STAGE_BY_ID[b.stageId];
  const items = [
    { name: stage.receiptProductName, price: stage.receiptPrice },
    { name: 'レジ袋（M）', price: 3 },
    { name: run.loadout.head === 'taped-mustache' ? 'テープ補強費' : '貫禄の演出料', price: 38 },
    { name: '気まずさ手数料', price: Math.round(b.suspicion) },
  ];
  if (!victory) items.push({ name: '母のひと言で全品取消', price: -items.reduce((sum, item) => sum + item.price, 0) });
  return items;
}

export function recordResult(run: Run, victory: boolean, save: SaveData): ResultSummary {
  const b = run.battle;
  const rank = rankBattle(b, victory);
  const endingId = victory && save.totalWins === 0 ? 'win-cocoa' : ending(run, rank);
  const isNewEnding = !save.unlockedEndings.includes(endingId);
  const newlyUnlockedItems = victory ?
    STAGE_BY_ID[b.stageId].unlocksOnClear.filter(id => !save.unlockedItems.includes(id)) : [];
  save.totalRuns++;
  if (isNewEnding) save.unlockedEndings.push(endingId);
  let isNewBest = false;
  if (b.mode === 'endless') {
    isNewBest = b.endlessWave > save.endlessBestStores || b.score > save.endlessBestScore;
    save.endlessBestStores = Math.max(b.endlessWave, save.endlessBestStores);
    save.endlessBestScore = Math.max(b.score, save.endlessBestScore);
  } else if (victory) {
    save.totalWins++;
    if (!save.clearedStages.includes(b.stageId)) save.clearedStages.push(b.stageId);
    save.unlockedItems.push(...newlyUnlockedItems);
    isNewBest = b.score > (save.stageBestScores[b.stageId] ?? 0);
    if (isNewBest) save.stageBestScores[b.stageId] = b.score;
    if (GRADES.indexOf(rank) > GRADES.indexOf(save.stageBestRanks[b.stageId] ?? 'F')) {
      save.stageBestRanks[b.stageId] = rank;
    }
  }
  return {
    victory, rank, endingId, isNewEnding, newlyUnlockedItems, isNewBest,
    stageId: b.stageId, mode: b.mode, endlessCleared: b.endlessWave, score: b.score,
    maxCombo: b.maxCombo, finalSuspicion: b.suspicion, elapsedMs: b.elapsedMs,
    loadout: { ...run.loadout }, activeSynergyId: run.stats.activeSynergyId,
    receiptItems: receipt(run, victory),
  };
}
