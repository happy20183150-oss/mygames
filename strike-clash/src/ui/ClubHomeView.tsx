import { useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronRight,
  Clapperboard,
  Download,
  FastForward,
  Home,
  Newspaper,
  Radio,
  Save,
  CalendarDays,
  Crown,
  Trophy,
  Users,
  ListOrdered,
  X,
  Zap,
} from 'lucide-react';
import type { CareerActionResult, CareerState } from '../shared/careerTypes';
import { CHARACTERS } from '../shared/characters';
import { TACTICAL_PRESETS } from '../shared/presets';
import { fixed, Portrait } from './common';
import { CAREER_STORAGE_KEY } from '../shared/careerApi';
import {
  Awards,
  Offers,
  ContractActions,
  MetaPatch,
  money,
  FormationPitch,
  matchPlayer,
  RatingBox,
  ClubBadge,
  getCharArt,
  bestCharacter,
  PatchChips,
  phaseLabel,
  rank,
  SponsorOffers,
  Standings,
  type CareerProps,
} from './careerCommon';

interface HomeProps extends CareerProps {
  startOfficial: () => void;
  runRound: (action: () => CareerActionResult) => void;
  openSquad: (id?: string) => void;
  openMarket: () => void;
}
interface SystemProps extends CareerProps {
  close: () => void;
  resetView: () => void;
  showTitle: () => void;
  replayStory: () => void;
  notify: (result: CareerActionResult) => void;
}

function Offseason({ state, dispatch, career, club, openMarket }: HomeProps) {
  return (
    <div className="c-stack" id="offseason">
      <section className="panel">
        <h2>
          <Trophy />
          オフシーズン総括
        </h2>
        {state.offseasonSummary && <Awards state={state} summary={state.offseasonSummary} />}
        <div className="spread">
          <h3>新人候補 ・ {state.scoutPool.length}名</h3>
          <button onClick={openMarket}>
            スカウト発掘へ <ChevronRight size={14} />
          </button>
        </div>
        {state.news
          .filter((n) => n.season === state.season && n.kind === 'youth')
          .map((n) => (
            <p key={n.id}>{n.text}</p>
          ))}
        <h3>引退選手</h3>
        <div className="c-row">
          {state.offseasonRetirements.map((r, i) => (
            <span key={i} className={'chip ' + (r.wasUserClub ? 'A' : '')}>
              {r.playerHandle} ・ {r.age}歳 / {r.clubName}
            </span>
          ))}
          {!state.offseasonRetirements.length && '今季の引退者はいません。'}
        </div>
      </section>
      <section className="panel">
        <h2>
          契約満了選手 <small>{state.expiringPlayerIds.length}名</small>
        </h2>
        {state.expiringPlayerIds.length > 0 && (
          <p>
            未更新のスタメンと最低人数の確保に必要な選手は、開幕時に1年自動更新されます。ほかの契約満了選手は退団します。
          </p>
        )}
        {state.expiringPlayerIds.map((id) => (
          <div key={id} className="spread c-item">
            <b>
              {state.players[id].player.handle}　更新年俸{' '}
              {money(career.getPlayerMarketInfo(id)?.renewalSalary ?? state.players[id].player.salary)}
            </b>
            <ContractActions dispatch={dispatch} playerId={id} />
          </div>
        ))}
        {!state.expiringPlayerIds.length && <p>更新待ちの選手はいません。</p>}
      </section>
      {state.nextSeasonPatchPreview && (
        <section className="panel">
          <h2>
            <Zap />
            来季のパッチ予告
          </h2>
          <MetaPatch entry={state.nextSeasonPatchPreview} />
        </section>
      )}
      <section className="panel">
        <h2>来季のスポンサー</h2>
        <SponsorOffers state={state} dispatch={dispatch} club={club} />
        <button
          className="primary next-season"
          onClick={() => {
            if (dispatch({ type: 'start_next_season' }).ok) window.scrollTo(0, 0);
          }}
        >
          Season {state.season + 1} を開幕する <ArrowRight size={18} />
        </button>
      </section>
    </div>
  );
}

export function SaveDialog({
  resetView,
  club,
  career,
  dispatch,
  notify,
  close,
  showTitle,
  replayStory,
}: SystemProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(club.name);
  const [short, setShort] = useState(club.shortName);
  const [json, setJson] = useState('');
  const [reset, setReset] = useState(false);
  const longShortName = [...short.replace(/\s+/g, '').toUpperCase()].length > 4;
  const valid = name.trim() && short.trim() && (reset || !longShortName);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  function save() {
    try {
      window.localStorage.setItem(CAREER_STORAGE_KEY, career.exportSave());
      notify({ ok: true, message: 'キャリアをセーブしました。' });
    } catch {
      notify({ ok: false, message: '保存できませんでした。JSONを書き出してください。' });
    }
  }
  async function copy() {
    const data = career.exportSave();
    try {
      await navigator.clipboard.writeText(data);
      notify({ ok: true, message: 'セーブデータをコピーしました。' });
    } catch {
      setJson(data);
      notify({ ok: false, message: '下の欄から手動でコピーしてください。' });
    }
  }
  function download() {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([career.exportSave()], { type: 'application/json' }));
    link.download = 'strike-clash-S' + career.getState().season + '.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  return (
    <dialog className="post save-dialog" aria-label="システム" ref={ref} onCancel={close}>
      <div className="spread result-header">
        <h2>
          <Save />
          システム
        </h2>
        <button aria-label="閉じる" onClick={close}>
          <X size={16} />
        </button>
      </div>
      <div className="post-body">
        <div className="spread">
          <button className="primary" onClick={save}>
            <Save size={16} />
            セーブ
          </button>
          <small>自動セーブ対応</small>
        </div>
        <div className="career-tabs">
          <button aria-pressed={!reset} onClick={() => setReset(false)}>
            クラブ名変更
          </button>
          <button aria-pressed={reset} onClick={() => setReset(true)}>
            新規クラブ
          </button>
        </div>
        <div className="pair names">
          <label>
            クラブ名
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} />
          </label>
          <label>
            略称
            <input value={short} onChange={(e) => setShort(e.target.value)} maxLength={5} />
          </label>
        </div>
        {longShortName && (
          <p role="alert">
            {reset
              ? '略称が4文字を超える場合は「KBR」で登録されます。'
              : '略称は4文字以内で入力してください。'}
          </p>
        )}
        {reset ? (
          <>
            <p className="down">現在のセーブを上書きし、Season 1 の Div.2 から開始します。</p>
            <button
              className="primary"
              disabled={!valid}
              onClick={() => {
                career.newCareer({ clubName: name.trim(), shortName: short.trim() });
                notify({ ok: true, message: '新しいクラブでキャリアを開始しました。' });
                resetView();
              }}
            >
              新規クラブで開始
            </button>
          </>
        ) : (
          <button
            disabled={!valid}
            onClick={() => {
              if (dispatch({ type: 'rename_club', name: name.trim(), shortName: short.trim() }).ok) close();
            }}
          >
            クラブ名を変更
          </button>
        )}
        <h3>セーブデータの書き出し</h3>
        <div className="c-row">
          <button onClick={copy}>JSONをコピー</button>
          <button onClick={download}>
            <Download size={15} />
            ダウンロード
          </button>
        </div>
        <h3>セーブデータの読み込み</h3>
        <textarea
          value={json}
          aria-label="セーブJSON"
          placeholder="セーブデータ（JSON）を貼り付け"
          onChange={(e) => setJson(e.target.value)}
        />
        <p>読み込むと現在のセーブを上書きします。</p>
        <button
          disabled={!json.trim()}
          onClick={() => {
            const result = career.importSave(json);
            notify(result);
            if (result.ok) resetView();
          }}
        >
          JSONを読み込む
        </button>
        <div className="c-row cinema-links">
          <button onClick={showTitle}>
            <Home size={16} /> タイトルへ
          </button>
          <button onClick={replayStory}>
            <Clapperboard size={16} /> 序章を再生
          </button>
        </div>
      </div>
    </dialog>
  );
}

const newsTitle = ['MATCHDAY', 'CLUB PRESS', 'META REPORT'];
function Spotlight({ state, club, engine, openSquad, headline }: HomeProps & { headline: string }) {
  const [slide, setSlide] = useState(0);
  const match = state.pendingMatch;
  const rival = match?.config[match.userSide === 'A' ? 'teamB' : 'teamA'];
  const opponent = match && state.clubs[match.opponentClubId];
  const ace = rival?.lineup[rival.tactics.aceSlotIndex ?? 0];
  const art = [
    state.phase === 'regular_season' ? 'story-03-clash' : 'hub-trophy',
    'hub-press',
    'story-02-clubhouse',
  ][slide];
  return (
    <section className="spotlight panel" aria-label="スポットライト">
      <div className="feature-art" key={art} style={{ backgroundImage: 'url(./art/' + art + '.png)' }} />
      <div className="spread feature-nav">
        <small>{newsTitle[slide]}</small>
        <div role="group" aria-label="ニュース切り替え">
          {newsTitle.map((title, i) => (
            <button
              key={title}
              aria-label={i + 1 + ' ' + title}
              aria-pressed={slide === i}
              onClick={() => setSlide(i)}
            >
              {i + 1}
            </button>
          ))}
        </div>
      </div>
      {slide === 0 && match && opponent && rival && ace ? (
        <>
          <div className="match-caption">
            <small className="eyebrow">
              {match.stageLabel}　/　{match.userSide === 'A' ? 'HOME' : 'AWAY'}
            </small>
            <h1>
              <em>VS</em> {opponent.name}
            </h1>
            <span>
              {rank(state, opponent)}　{TACTICAL_PRESETS[rival.tactics.preset].label}
            </span>
            <div className="rival-ace">
              <img src={getCharArt(ace.characterId)} alt={CHARACTERS[ace.characterId].name} />
              <div>
                <small>{rival.tactics.aceSlotIndex === null ? 'PICK UP' : 'RIVAL ACE'}</small>
                <b>
                  {ace.player.handle} ・ {CHARACTERS[ace.characterId].name}
                </b>
              </div>
              <RatingBox
                value={
                  engine.evaluatePlayerForCharacter(ace.player, ace.characterId, state.activePatch)
                    .effectiveOvr
                }
              />
            </div>
          </div>
          <div className="opposition">
            {rival.lineup.map(({ player, characterId }) => {
              const profile = engine.evaluatePlayerForCharacter(player, characterId, state.activePatch);
              return (
                <div
                  key={player.id}
                  title={CHARACTERS[characterId].name + ' ・ 熟練度 ' + profile.characterMastery}
                >
                  <Portrait id={characterId} side={match.userSide === 'A' ? 'B' : 'A'} size={34} />
                  <div>
                    <b>{player.handle}</b>
                    <small>OVR {fixed(profile.effectiveOvr)}</small>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <div className="match-caption" key={slide}>
          {slide === 0 ? (
            <>
              <small className="eyebrow">SEASON {state.season}</small>
              <h1>{phaseLabel(state)}</h1>
              <p>
                {state.phase === 'offseason'
                  ? club.name + ' の今季の成績と来季の契約を確認しましょう。'
                  : (state.phase === 'masters_cup'
                        ? state.masters
                        : state.phase === 'worlds'
                          ? state.worlds
                          : null
                      )?.matches.some((m) => [m.homeClubId, m.awayClubId].includes(club.id))
                    ? '自クラブの試合は終了しました。'
                    : '今大会は自クラブの出場がありません。'}
              </p>
            </>
          ) : slide === 1 ? (
            <>
              <small className="eyebrow">{club.name}　/　PRESS ROOM</small>
              <h2>{headline}</h2>
              <button onClick={() => document.getElementById('club-news')?.scrollIntoView()}>
                クラブニュースへ <ChevronRight size={15} />
              </button>
            </>
          ) : (
            <>
              <small className="eyebrow">BALANCE PATCH</small>
              <h1>{state.activePatch.name}</h1>
              <PatchChips patch={state.activePatch} />
              <p>{state.activePatch.notes}</p>
              <button onClick={() => openSquad()}>
                キャラ別特訓で熟練度を伸ばす <ChevronRight size={15} />
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
}

function TeamPanel(props: HomeProps) {
  const { club, engine, state, openSquad } = props;
  const team = club.starters.map((s) => state.players[s.playerId]);
  const profiles = team.map((p, i) =>
    engine.evaluatePlayerForCharacter(matchPlayer(state, p), club.starters[i].characterId, state.activePatch),
  );
  const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  return (
    <section className="panel team-panel">
      <div className="spread">
        <h2>
          <Users />
          チームスピリット
        </h2>
        <small>4 vs 4</small>
      </div>
      <div className="spirit">
        <div>
          <small>実効 OVR</small>
          <strong>{fixed(avg(profiles.map((p) => p.effectiveOvr)))}</strong>
        </div>
        <span title="先発の平均実効連携">
          連携 <RatingBox value={avg(profiles.map((p) => p.effectiveTeamwork))} />
        </span>
        <span>
          疲労 <b>{Math.round(avg(team.map((p) => p.fatigue)))}</b>
        </span>
      </div>
      <FormationPitch {...props} choose={openSquad} />
      <button className="formation-link" onClick={() => openSquad()}>
        {TACTICAL_PRESETS[club.tactics.preset].label}{' '}
        <span>
          編成へ <ChevronRight size={14} />
        </span>
      </button>
    </section>
  );
}

function LeaguePanel({ state }: HomeProps) {
  const division = state.standings.div1.some((r) => r.isUser) ? 1 : 2;
  const rows = division === 1 ? state.standings.div1 : state.standings.div2;
  const leaders = Object.values(state.players)
    .filter((p) => rows.some((r) => r.clubId === p.clubId) && p.seasonStats.goals > 0)
    .sort((a, b) => b.seasonStats.goals - a.seasonStats.goals)
    .slice(0, 3);
  return (
    <aside className="league-panel">
      <Standings state={state} division={division} compact />
      <section className="panel scorers">
        <h2>
          <Crown />
          得点ランキング <small>TOP 3</small>
        </h2>
        {[0, 1, 2].map((i) => {
          const p = leaders[i];
          return (
            <div className="scorer-line" key={i}>
              <em>{i + 1}</em>
              {p ? (
                <>
                  <Portrait id={bestCharacter(p.player)} size={30} />
                  <b>{p.player.handle}</b>
                  <small>{state.clubs[p.clubId!].shortName}</small>
                  <strong>{p.seasonStats.goals}</strong>
                </>
              ) : (
                <span>{i === 0 ? '得点者なし' : '—'}</span>
              )}
            </div>
          );
        })}
      </section>
    </aside>
  );
}

const schedule = [1, 2, 3, 4, 5, 'masters', 6, 7, 8, 9, 10, 'playoff', 'worlds'] as const;
function Timeline({ state }: { state: CareerState }) {
  const active =
    state.phase === 'regular_season' ? state.round : state.phase === 'masters_cup' ? 'masters' : state.phase;
  const fixtures = state.fixtures.filter(
    (f) => f.season === state.season && [f.homeClubId, f.awayClubId].includes(state.userClubId),
  );
  return (
    <section className="panel season-dates">
      <h2>
        <CalendarDays />
        シーズン日程 <small>SEASON {String(state.season).padStart(2, '0')}</small>
      </h2>
      <div className="dates">
        {schedule.map((key) => {
          const league = typeof key === 'number';
          const matches =
            key === 'masters' || key === 'worlds'
              ? (state[key]?.matches ?? [])
                  .filter(
                    (m) =>
                      m.homeClubId && m.awayClubId && [m.homeClubId, m.awayClubId].includes(state.userClubId),
                  )
                  .map((m) => ({
                    ...m,
                    stageLabel: m.label,
                    homeClubId: m.homeClubId!,
                    awayClubId: m.awayClubId!,
                  }))
              : fixtures.filter((f) =>
                  league ? f.competition.startsWith('league_') && f.round === key : f.competition === key,
                );
          const f = matches.find((m) => !m.result) ?? matches.at(-1);
          const home = f?.homeClubId === state.userClubId;
          const opponent = f && state.clubs[home ? f.awayClubId : f.homeClubId];
          const result = f?.result;
          const outcome =
            result && (result.winner === 'draw' ? 'D' : result.winner === (home ? 'A' : 'B') ? 'W' : 'L');
          return (
            <div
              key={key}
              aria-current={active === key ? 'step' : undefined}
              title={matches
                .map(
                  (m) =>
                    m.stageLabel +
                    ' ' +
                    state.clubs[m.homeClubId].shortName +
                    (m.result ? ' ' + m.result.scoreA + ' – ' + m.result.scoreB + ' ' : ' vs ') +
                    state.clubs[m.awayClubId].shortName,
                )
                .join('\n')}
            >
              <small>{league ? '第' + key + '節' : key === 'playoff' ? '入替戦' : key.toUpperCase()}</small>
              {opponent ? <ClubBadge club={opponent} /> : <Trophy size={22} className="gold" />}
              <b>{opponent?.shortName ?? '—'}</b>
              {outcome ? (
                <span className={'result-' + outcome}>{outcome}</span>
              ) : (
                <small>{opponent ? (home ? 'HOME' : 'AWAY') : 'CUP'}</small>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function ActionCard({ state, career, runRound, startOfficial }: HomeProps) {
  const match = state.pendingMatch;
  return (
    <section className="panel advance">
      <small className="eyebrow">
        {match ? 'NEXT MATCH' : 'NEXT STAGE'}　/　{phaseLabel(state)}
      </small>
      {match ? (
        <>
          <div>
            勝利賞金 <b className="gold">{money(match.prizeWin)}</b>　出場 {money(match.prizeParticipation)}
          </div>
          <button className="primary" onClick={startOfficial}>
            <Radio size={18} />
            試合をリアルタイム観戦
          </button>
          <button onClick={() => runRound(() => career.simulateUserMatchNow())}>
            <FastForward size={16} />
            即シミュレート
          </button>
        </>
      ) : state.phase === 'offseason' ? (
        <>
          <span>契約満了 {state.expiringPlayerIds.length}名 ・ スポンサー選択</span>
          <button className="primary" onClick={() => document.getElementById('offseason')?.scrollIntoView()}>
            来季の準備へ <ChevronRight size={16} />
          </button>
        </>
      ) : (
        <>
          <span>残りの試合をシミュレートします。</span>
          <button
            className="primary"
            onClick={() => runRound(() => career.dispatch({ type: 'advance_non_user_phase' }))}
          >
            大会を進行する <ChevronRight size={16} />
          </button>
        </>
      )}
    </section>
  );
}

export function ClubHomeView(props: HomeProps) {
  const { state } = props;
  const news = [...state.news].sort((a, b) => b.id - a.id).slice(0, 15);
  const headline = news[0]?.text ?? '新シーズン開幕。4人のスタメンを選び、頂点へ。';
  const bracket =
    state.phase === 'masters_cup' ? state.masters : state.phase === 'worlds' ? state.worlds : null;
  const playoff = state.fixtures.find((f) => f.competition === 'playoff' && f.season === state.season);
  return (
    <div className="career c-stack hub">
      <div className="ticker">
        <b>
          <Radio size={14} /> SC NEWS
        </b>
        <span>{headline}</span>
        <strong title={state.activePatch.notes}>
          <Zap size={14} />
          {state.activePatch.name}
        </strong>
      </div>
      <div className="hub-grid">
        <Spotlight {...props} key={state.phase + state.round} headline={headline} />
        <TeamPanel {...props} />
        <LeaguePanel {...props} />
      </div>
      <div className="season-row">
        <Timeline state={state} />
        <ActionCard {...props} />
      </div>
      {state.phase === 'offseason' && <Offseason {...props} />}
      {!state.pendingMatch && (bracket || state.phase === 'playoff') && (
        <section className="panel">
          <h2>
            <ListOrdered />
            {phaseLabel(state)}
          </h2>
          {bracket?.matches.map((m) => (
            <div className="spread c-item" key={m.id}>
              <small>{m.label}</small>
              <b>
                {m.homeClubId ? state.clubs[m.homeClubId].name : '未定'}　
                {m.result ? m.result.scoreA + ' – ' + m.result.scoreB : 'vs'}　
                {m.awayClubId ? state.clubs[m.awayClubId].name : '未定'}
              </b>
            </div>
          ))}
          {state.phase === 'playoff' && (
            <p>
              {playoff
                ? state.clubs[playoff.homeClubId].name + ' vs ' + state.clubs[playoff.awayClubId].name
                : 'Div.1 5位 vs Div.2 2位'}
            </p>
          )}
        </section>
      )}
      {state.incomingOffers.length > 0 && <Offers {...props} />}
      <section className="panel" id="club-news">
        <h2>
          <Newspaper />
          クラブニュース <small>NEWS</small>
        </h2>
        <div className="club-news">
          {news.map((n) => (
            <div className="c-item" key={n.id}>
              <small>
                S{n.season} / {n.round}節
              </small>
              {n.text}
            </div>
          ))}
          {!news.length && <p>新しいニュースはありません。</p>}
        </div>
      </section>
    </div>
  );
}
