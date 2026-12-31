import type { SportEngineApi } from '../../shared/api';
import type { CareerEngineApi } from '../../shared/careerApi';
import type { CareerAction, CareerActionResult, CareerState } from '../../shared/careerTypes';
import type { MatchState } from '../../shared/types';
import { MatchSim } from '../matchEngine';
import { applyAction } from './actions';
import { financeForecast, marketInfo } from './economy';
import { parseSave } from './save';
import { refreshPendingMatch, resolveStage } from './seasonSim';
import { hashSeed } from './util';
import { createWorld } from './worldGen';

const DEFAULT_SEED = 20260401;

const fail = (message: string): CareerActionResult => ({ ok: false, message });

/** Why a finished live match is not the official fixture that is waiting to be decided, or null if it is. */
function mismatch(state: CareerState, s: MatchState): string | null {
  const p = state.pendingMatch!;
  const { teamA, teamB } = p.config;
  if (s.seed !== p.config.seed) return '準備された公式戦とは別の試合です。もう一度公式戦を開始してください。';
  const same = (['A', 'B'] as const).every((side) => {
    const expected = (side === 'A' ? teamA : teamB).lineup.map((l) => l.player.id).sort().join();
    return expected === s.units.filter((u) => u.team === side).map((u) => u.playerId).sort().join();
  });
  return same ? null : '試合開始後に編成が変わったため確定できません。もう一度公式戦を開始してください。';
}

export function buildCareerEngine(sport: SportEngineApi, savedJson?: string): CareerEngineApi {
  const saved = savedJson ? parseSave(savedJson) : null;
  let state = saved && 'state' in saved ? saved.state : fresh(DEFAULT_SEED);
  let snapshot: CareerState | null = null;
  const listeners = new Set<(s: CareerState) => void>();

  // Snapshots are isolated copies: nothing a consumer does can reach the live world.
  const current = (): CareerState => (snapshot ??= structuredClone(state));
  const replace = (next: CareerState): void => {
    state = next;
    snapshot = null;
    if (listeners.size === 0) return;
    const s = current();
    for (const l of [...listeners]) l(s);
  };
  /** All-or-nothing: work on a draft and only adopt it when the whole operation succeeded. */
  const transact = (fn: (draft: CareerState) => CareerActionResult): CareerActionResult => {
    const draft = structuredClone(state);
    const result = fn(draft);
    if (result.ok) replace(draft);
    return result;
  };

  const commit = (final: MatchState): CareerActionResult => {
    if (!state.pendingMatch) return fail('確定待ちの公式戦がありません。');
    if (final.phase !== 'finished') return fail('試合がまだ終了していません。');
    const why = mismatch(state, final);
    if (why) return fail(why);
    const { stageLabel, userSide, opponentName } = state.pendingMatch;
    return transact((draft) => {
      resolveStage(draft, final);
      const [mine, theirs] = userSide === 'A' ? [final.scoreA, final.scoreB] : [final.scoreB, final.scoreA];
      return { ok: true, message: `${stageLabel}：${opponentName}戦は${mine}-${theirs}。結果が確定しました。` };
    });
  };

  return {
    getState: current,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispatch: (action: CareerAction) => transact((draft) => applyAction(draft, action)),
    prepareUserMatch() {
      if (!state.pendingMatch) return null;
      const pending = structuredClone(state.pendingMatch);
      sport.loadMatch(pending.config, pending.config.seed);
      return pending;
    },
    commitUserMatchResult: commit,
    simulateUserMatchNow() {
      const p = state.pendingMatch;
      if (!p) return fail('シミュレートできる公式戦がありません。');
      return commit(new MatchSim(p.config, p.config.seed).runToEnd());
    },
    getFinanceForecast: () => financeForecast(state),
    getPlayerMarketInfo: (playerId) => marketInfo(state, playerId),
    exportSave: () => JSON.stringify(state),
    importSave(json) {
      const parsed = parseSave(json);
      if ('error' in parsed) return fail(parsed.error);
      replace(parsed.state);
      return { ok: true, message: `Season ${state.season}のセーブデータを読み込みました。` };
    },
    newCareer(options = {}) {
      const seed = Number.isFinite(options.seed) ? Math.floor(options.seed!) : hashSeed(state.seed, state.season, state.round, 'new');
      replace(fresh(seed, options));
      return current();
    },
  };
}

function fresh(seed: number, options: { clubName?: string; shortName?: string } = {}): CareerState {
  const state = createWorld(seed, options);
  refreshPendingMatch(state);
  return state;
}
