import { useLayoutEffect, useRef } from 'react';
import { Dices, Medal, RotateCcw, Settings2, Trophy, X } from 'lucide-react';
import type { MatchState, TeamMatchStats } from '../shared/types';
import { CHARACTERS } from '../shared/characters';
import { fixed, Meter, Portrait, roundedPossession } from './common';

import type { OfficialMatch } from './SpectatorView';

const comparisons = [
  ['支配率', 'possessionPct'],
  ['シュート', 'shots'],
  ['枠内', 'shotsOnTarget'],
  ['ダイレクトボレー', 'volleyShots'],
  ['パス成功率', 'accuracy'],
  ['フライパス', 'flyPassesCompleted'],
  ['空中競り勝ち', 'aerialContestsWon'],
  ['奪取', 'steals'],
  ['セーブ', 'saves'],
  ['ダメージ', 'damageDealt'],
  ['K.O.', 'knockdownsDealt'],
  ['完全回避', 'perfectDodges'],
  ['スキル', 'skillsUsed'],
] as const;
const columnTitles: Record<string, string> = {
  ボレー: 'ダイレクトボレー得点 / 試行',
  '飛成/飛試': 'フライパス成功数 / 試行数',
};
function accuracy(team: TeamMatchStats) {
  return team.passesAttempted ? (100 * team.passesCompleted) / team.passesAttempted : 0;
}

export function PostMatchModal({
  s,
  close,
  replay,
  rematch,
  edit,
  careerMatch,
}: {
  careerMatch?: OfficialMatch;
  s: MatchState;
  close: () => void;
  replay: () => void;
  rematch: () => void;
  edit: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const mvp = s.mvpUnitId ? s.playerStats[s.mvpUnitId] : undefined;
  const { A, B } = s.teamStats;
  return (
    <dialog className="post" ref={ref} aria-label="試合結果" onCancel={close}>
      <div className="spread result-header">
        <h2>
          <Trophy />
          試合結果 <small>FULL TIME ・ {careerMatch ? careerMatch.stageLabel : 'SEED ' + s.seed}</small>
        </h2>
        <button aria-label="閉じる" onClick={close}>
          <X size={17} />
        </button>
      </div>
      <div className="post-body">
        <div className={'winner ' + s.winner}>
          <div className="spread">
            <b className="A">{s.teamAShort}</b>
            <strong>
              {s.scoreA} – {s.scoreB}
            </strong>
            <b className="B">{s.teamBShort}</b>
          </div>
          <h1>
            {s.winner === 'draw'
              ? 'DRAW ・ 引き分け'
              : (s.winner === 'A' ? s.teamAName : s.teamBName) + '  WIN!'}
          </h1>
        </div>
        <div className="post-grid">
          <div className="panel compare">
            <h2>チーム比較</h2>
            {comparisons.map(([label, key]) => {
              const [a, b] =
                key === 'possessionPct'
                  ? roundedPossession(s.teamStats)
                  : key === 'accuracy'
                    ? [accuracy(A), accuracy(B)]
                    : [A[key], B[key]];
              const suffix = key === 'possessionPct' || key === 'accuracy' ? '%' : '';
              return (
                <div key={key}>
                  <b className="A">
                    {Math.round(a)}
                    {suffix}
                  </b>
                  <Meter value={a / Math.max(1, a, b)} />
                  <span title={key === 'flyPassesCompleted' ? 'フライパス成功数' : undefined}>{label}</span>
                  <Meter value={b / Math.max(1, a, b)} />
                  <b className="B">
                    {Math.round(b)}
                    {suffix}
                  </b>
                </div>
              );
            })}
          </div>
          <div>
            {mvp && (
              <div className={'mvp ' + mvp.team}>
                <Portrait side={mvp.team} id={mvp.characterId} size={64} />
                <div>
                  <small className="inline">
                    <Medal size={16} />
                    MVP ・ {fixed(mvp.mvpScore)} PT
                  </small>
                  <h2>
                    {mvp.playerHandle} / {CHARACTERS[mvp.characterId].name}
                  </h2>
                  <span>
                    {mvp.goals} ゴール　{mvp.assists} アシスト　{mvp.steals} 奪取
                  </span>
                </div>
              </div>
            )}
            <div className="panel timeline">
              <h2>ゴールタイムライン</h2>
              {s.goals.map((g) => (
                <div key={g.id} className={g.team}>
                  <time>{g.clockText}</time>
                  <b>{g.scorerHandle}</b>
                  {g.assisterHandle && <span>← {g.assisterHandle}</span>}
                  {g.isVolley && <small className="volley">VOLLEY</small>}
                  {g.isPowerShot && <small>POWER</small>}
                  {g.isOvertime && <small>OT</small>}
                </div>
              ))}
              {!s.goals.length && <p>ゴールなし</p>}
            </div>
          </div>
        </div>
        <h2>
          選手別スタッツ <small>BOX SCORE</small>
        </h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                {[
                  '選手',
                  'キャラ',
                  '得点',
                  'アシスト',
                  'シュート',
                  '枠内',
                  'ボレー',
                  'パス成功/試行',
                  '飛成/飛試',
                  '空中勝',
                  '奪取',
                  'セーブ',
                  '与ダメ',
                  'K.O.',
                  '被KO',
                  '完全回避',
                  'スキル',
                  '保持秒',
                  '基礎',
                  '熟練',
                  '実効',
                  'MVP点',
                ].map((v) => (
                  <th key={v} title={columnTitles[v]}>
                    {v}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Object.values(s.playerStats).map((p) => (
                <tr key={p.unitId}>
                  <td className={p.team} title={p.playerName}>
                    {p.playerHandle}
                  </td>
                  <td>{CHARACTERS[p.characterId].name}</td>
                  {[
                    p.goals,
                    p.assists,
                    p.shots,
                    p.shotsOnTarget,
                    p.volleyGoals + '/' + p.volleyShots,
                    p.passesCompleted + '/' + p.passesAttempted,
                    p.flyPassesCompleted + '/' + p.flyPassesAttempted,
                    p.aerialContestsWon,
                    p.steals,
                    p.saves,
                    Math.round(p.damageDealt),
                    p.knockdownsDealt,
                    p.timesKnockedDown,
                    p.perfectDodges,
                    p.skillsUsed,
                    fixed(p.possessionSec),
                    p.baseOvr,
                    p.mastery,
                    p.effectiveOvr,
                    fixed(p.mvpScore),
                  ].map((v, i) => (
                    <td key={i}>{v}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="result-actions">
        {careerMatch ? (
          <button className="primary commit" onClick={() => careerMatch.onCommit(s)}>
            <Trophy />
            試合結果を確定して経営へ戻る
          </button>
        ) : (
          <>
            <button onClick={edit}>
              <Settings2 />
              編成・ルールを編集
            </button>
            <button onClick={replay}>
              <RotateCcw />
              同シードリプレイ
            </button>
            <button className="primary" onClick={rematch}>
              <Dices />
              別シードで再戦
            </button>
          </>
        )}
      </div>
    </dialog>
  );
}
