import { useState } from 'react';
import { CalendarDays, Crown, Medal, Trophy, Zap } from 'lucide-react';
import type { CareerState, TournamentBracket } from '../shared/careerTypes';
import { fixed, Portrait } from './common';
import { computeBaseOvr } from '../shared/presets';
import { RatingBox, Awards, MetaPatch, money, Standings, SubTabs, type CareerProps } from './careerCommon';

function Domestic({ state }: { state: CareerState }) {
  const fixtures = state.fixtures.filter(
    (f) => f.season === state.season && f.competition !== 'masters' && f.competition !== 'worlds',
  );
  const rounds = [...new Set(fixtures.filter((f) => f.competition !== 'playoff').map((f) => f.round))].sort(
    (a, b) => a - b,
  );
  const [choice, setChoice] = useState(String(state.round));
  const playoff = fixtures.some((f) => f.competition === 'playoff');
  const current = rounds.includes(Number(choice)) || (choice === 'playoff' && playoff) ? choice : 'all';
  return (
    <>
      <div className="c-two">
        <Standings state={state} division={1} />
        <Standings state={state} division={2} />
      </div>
      <section className="panel">
        <h2>
          <CalendarDays />
          国内リーグ日程 <small>SEASON {state.season}</small>
        </h2>
        <div className="c-row">
          {['all', ...rounds.map(String), ...(playoff ? ['playoff'] : [])].map((key) => (
            <button key={key} aria-pressed={current === key} onClick={() => setChoice(key)}>
              {key === 'all' ? '全日程' : key === 'playoff' ? '入替戦' : '第' + key + '節'}
            </button>
          ))}
        </div>
        {fixtures
          .filter(
            (f) =>
              current === 'all' ||
              (f.competition === 'playoff' ? current === 'playoff' : String(f.round) === current),
          )
          .sort((a, b) => a.round - b.round || a.competition.localeCompare(b.competition))
          .map((f) => {
            const home = state.clubs[f.homeClubId],
              away = state.clubs[f.awayClubId],
              r = f.result;
            return (
              <div className={'fixture ' + (home.isUser || away.isUser ? 'my-row' : '')} key={f.id}>
                <small>{f.stageLabel}</small>
                <b>{home.name}</b>
                <strong>{r ? r.scoreA + ' – ' + r.scoreB : 'VS'}</strong>
                <b>{away.name}</b>
                {r ? (
                  <div className="c-row">
                    <span className="gold">MVP {r.mvpHandle}</span>
                    <span>空中勝 {r.totalAerialWins}</span>
                    <span>ボレー {r.totalVolleyGoals}</span>
                    <span>K.O. {r.totalKnockdowns}</span>
                  </div>
                ) : (
                  <small>試合前</small>
                )}
              </div>
            );
          })}
      </section>
    </>
  );
}

const stages = { qf: '準々決勝', sf: '準決勝', final: '決勝' };
function Bracket({
  state,
  competition,
}: {
  state: CareerState;
  competition: TournamentBracket['competition'];
}) {
  const bracket = state[competition];
  const worlds = competition === 'worlds';
  const champion = bracket?.championClubId && state.clubs[bracket.championClubId];
  return (
    <section className="panel">
      <div
        className="spread cup-banner"
        style={{
          backgroundImage:
            "linear-gradient(90deg,#091327 8%,#09132755 47%,#09132700 60%,#091327ee 93%),url('./art/hub-trophy.png')",
        }}
      >
        <h2>
          <Trophy />
          {bracket?.title ?? (worlds ? '世界大会 Worlds' : 'Masters Cup')}
          <small>{worlds ? '8 TEAMS' : '4 TEAMS'}</small>
        </h2>
        {champion && (
          <b className="inline gold">
            <Crown size={17} />
            優勝　{champion.name}
          </b>
        )}
      </div>
      {!bracket ? (
        <p>
          {worlds
            ? '入替戦後、Div.1 上位2クラブと海外6クラブが世界一を争います。'
            : '第5節終了後、Div.1 上位2クラブと海外2クラブが出場します。'}{' '}
          組み合わせ発表をお待ちください。
        </p>
      ) : (
        <div className="bracket">
          {(Object.keys(stages) as (keyof typeof stages)[])
            .filter((key) => worlds || key !== 'qf')
            .map((key) => {
              const matches = bracket.matches.filter((m) => m.stage === key);
              return (
                <div key={key}>
                  <h3>{stages[key]}</h3>
                  <div className="bracket-stage">
                    {Array.from({ length: { qf: 4, sf: 2, final: 1 }[key] }, (_, i) => {
                      const m = matches[i];
                      return (
                        <div className="bracket-game" key={i}>
                          {[m?.homeClubId, m?.awayClubId].map((id, j) => {
                            const club = id && state.clubs[id],
                              won = m?.result?.winner === (j ? 'B' : 'A');
                            return (
                              <div
                                key={j}
                                className={
                                  club && club.id === bracket.championClubId
                                    ? 'champion'
                                    : won
                                      ? 'round-win'
                                      : ''
                                }
                                style={{ borderLeftColor: club ? club.primaryColor : undefined }}
                              >
                                <small>{club ? club.region : '—'}</small>
                                <span>{club ? club.name : '未定'}</span>
                                <b>{m?.result ? (j ? m.result.scoreB : m.result.scoreA) : '–'}</b>
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
        </div>
      )}
    </section>
  );
}

const columns = [
  ['goals', '得点'],
  ['assists', 'アシスト'],
  ['mvpCount', 'MVP'],
  ['totalMvpScore', 'MVP点'],
  ['volleyGoals', 'ボレー得点'],
  ['aerialWins', '空中勝'],
  ['steals', '奪取'],
  ['saves', 'セーブ'],
  ['knockdowns', 'K.O.'],
] as const;
function Leaderboard({ state }: { state: CareerState }) {
  const [all, setAll] = useState(false);
  const [sort, setSort] = useState<(typeof columns)[number][0]>('goals');
  const [ascending, setAscending] = useState(false);
  const rows = Object.values(state.players)
    .filter((p) => all || p.retiredSeason === null || p.retiredSeason === state.season)
    .map((p) => ({
      id: p.id,
      handle: p.player.handle,
      ovr: computeBaseOvr(p.player),
      team: p.retiredSeason !== null ? '引退' : p.clubId ? state.clubs[p.clubId].name : 'フリー',
      mine: p.clubId === state.userClubId,
      alumni: p.originClubId === state.userClubId && p.clubId !== state.userClubId,
      stats: all ? p.careerStats : p.seasonStats,
    }));
  if (all)
    for (const p of state.hallOfFame) {
      if (!state.players[p.playerId])
        rows.push({
          id: p.playerId,
          handle: p.handle,
          ovr: p.peakOvr,
          team: p.lastClubName + '（引退）',
          mine: false,
          alumni: p.wasUserPlayer,
          stats: p.careerStats,
        });
    }
  rows.sort(
    (a, b) => (ascending ? 1 : -1) * (a.stats[sort] - b.stats[sort]) || b.stats.matches - a.stats.matches,
  );
  return (
    <section className="panel">
      <div className="spread">
        <h2>
          <Medal />
          選手ランキング
        </h2>
        <div className="segments">
          <button aria-pressed={!all} onClick={() => setAll(false)}>
            今季
          </button>
          <button aria-pressed={all} onClick={() => setAll(true)}>
            通算
          </button>
        </div>
      </div>
      <div className="table-wrap long-table">
        <table className="leaderboard">
          <thead>
            <tr>
              <th>#</th>
              <th>選手</th>
              <th>クラブ</th>
              <th title="現役選手は基礎OVR、殿堂入り選手は最高OVR">OVR</th>
              <th>試合</th>
              {columns.map(([key, label]) => (
                <th key={key} aria-sort={sort === key ? (ascending ? 'ascending' : 'descending') : 'none'}>
                  <button
                    onClick={() => {
                      setAscending(sort === key && !ascending);
                      setSort(key);
                    }}
                  >
                    {label}
                    {sort === key ? (ascending ? '↑' : '↓') : ''}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((p, i) => (
              <tr key={p.id} className={p.mine ? 'my-row' : ''}>
                <td>{i + 1}</td>
                <td>
                  {p.handle}{' '}
                  {p.mine ? (
                    <span className="chip A">自クラブ</span>
                  ) : p.alumni ? (
                    <span className="chip gold">出身</span>
                  ) : null}
                </td>
                <td>{p.team}</td>
                <td>
                  <RatingBox value={p.ovr} />
                </td>
                <td>{p.stats.matches}</td>
                {columns.map(([key]) => (
                  <td key={key} className={sort === key ? 'c-cyan' : ''}>
                    {key === 'totalMvpScore' ? fixed(p.stats[key]) : p.stats[key]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Records({ state }: { state: CareerState }) {
  const record = state.recordTransfer;
  return (
    <>
      <Leaderboard state={state} />
      <section className="panel">
        <h2>
          <Trophy />
          歴代王者＆シーズン履歴
        </h2>
        {[...state.seasonHistory]
          .sort((a, b) => b.season - a.season)
          .map((s) => (
            <Awards key={s.season} summary={s} state={state} />
          ))}
        {!state.seasonHistory.length && <p>シーズン終了後、歴代王者と個人賞を掲載します。</p>}
      </section>
      <section className="panel">
        <h2>最高額移籍記録</h2>
        {record ? (
          <div className="c-row">
            <b className="gold">{money(record.fee)}</b>S{record.season} ・ {record.playerHandle}　
            {record.fromClubName} → {record.toClubName}
          </div>
        ) : (
          <p>移籍記録はまだありません。</p>
        )}
      </section>
      <section className="panel">
        <h2>
          <Crown />
          殿堂入り
        </h2>
        <div className="c-cards">
          {state.hallOfFame.map((h) => (
            <article className="c-tile" key={h.playerId}>
              <div className="inline">
                <Portrait id={h.favoriteCharacterId} />
                <div>
                  <b className="gold">{h.handle}</b> ・ {h.lastClubName}
                  <div>
                    S{h.retiredSeason} 引退 ・ {h.finalAge}歳
                  </div>
                </div>
              </div>
              <div>
                最高 OVR <RatingBox value={h.peakOvr} /> ・ M{h.peakMastery} ・ 優勝 {h.titlesWon}回
              </div>
              <span>
                {h.careerStats.goals} 得点 ・ {h.careerStats.assists} アシスト ・ MVP {h.careerStats.mvpCount}
                回
              </span>
            </article>
          ))}
        </div>
        {!state.hallOfFame.length && <p>殿堂入りした選手はまだいません。</p>}
      </section>
      <section className="panel">
        <h2>
          <Zap />
          パッチ＆メタ変遷履歴
        </h2>
        {[...state.patchHistory]
          .sort((a, b) => b.season - a.season)
          .map((entry) => (
            <MetaPatch key={entry.season} entry={entry} />
          ))}
        {!state.patchHistory.length && <p>今季のパッチ　{state.activePatch.name}</p>}
      </section>
    </>
  );
}
export function WorldRecordsView({ state }: CareerProps) {
  const [tab, select] = useState(0);
  return (
    <div className="career c-stack">
      <SubTabs
        labels={['国内リーグ順位＆日程', '国際大会・世界大会', 'ランキング・歴代記録']}
        tab={tab}
        select={select}
      />
      {tab === 0 ? (
        <Domestic state={state} />
      ) : tab === 1 ? (
        <>
          <Bracket state={state} competition="masters" />
          <Bracket state={state} competition="worlds" />
        </>
      ) : (
        <Records state={state} />
      )}
    </div>
  );
}
