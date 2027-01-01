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
  Shield,
  Trophy,
  Users,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import type { CareerActionResult, Club, PendingCareerMatch } from '../shared/careerTypes';
import { CHARACTERS } from '../shared/characters';
import { TACTICAL_PRESETS } from '../shared/presets';
import { fixed, Portrait } from './common';
import { padX, padY, paintStadium } from './field';
import {
  Awards,
  ContractActions,
  MetaPatch,
  money,
  Offers,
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
  openSquad: () => void;
  showTitle: () => void;
  replayStory: () => void;
  notify: (result: CareerActionResult) => void;
}

function Overview({ state, club, career }: CareerProps) {
  const f = career.getFinanceForecast();
  return (
    <section className="panel overview">
      <div>
        <small>
          <Shield /> MY CLUB
        </small>
        <h1>{club.name}</h1>
        <b className="A">{rank(state, club)}</b>
      </div>
      <div>
        <small>
          <Wallet /> クラブ資金
        </small>
        <strong className={f.inDebt || f.transferFrozen ? 'down' : ''}>{money(f.cash)}</strong>
        <span>
          1節収支見込み <b className={f.perRoundNet < 0 ? 'down' : 'up'}>{money(f.perRoundNet, true)}</b>
        </span>
        {(f.inDebt || f.transferFrozen) && (
          <b className="down">{f.transferFrozen ? '移籍凍結中' : '赤字警告'}</b>
        )}
      </div>
      <div>
        <small>
          <Trophy /> クラブ評判
        </small>
        <strong>{club.reputation}</strong>
        <span>
          優勝　国内 <b>{club.titlesDomestic}</b>　国際 <b>{club.titlesMasters}</b>　世界{' '}
          <b>{club.titlesWorlds}</b>
        </span>
      </div>
      <div title={state.activePatch.notes}>
        <small>
          <Zap /> 適用パッチ
        </small>
        <strong>{state.activePatch.name}</strong>
        <PatchChips patch={state.activePatch} />
      </div>
    </section>
  );
}

function FaceOff({ match, state }: { match: PendingCareerMatch; state: CareerProps['state'] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { rules, teamA, teamB } = match.config;
  useLayoutEffect(() => {
    const ctx = ref.current!.getContext('2d')!;
    ctx.save();
    ctx.translate(padX, padY);
    paintStadium(ctx, rules);
    ctx.restore();
  }, [rules]);
  return (
    <div className="face-off">
      <canvas
        ref={ref}
        aria-hidden="true"
        className="pitch"
        width={rules.fieldWidth + 2 * padX}
        height={rules.fieldHeight + 2 * padY}
      />
      {[teamA, teamB].map((team, i) => {
        const side = i === 0 ? 'A' : 'B';
        const mine = side === match.userSide;
        const club = state.clubs[mine ? state.userClubId : match.opponentClubId];
        const ace = team.lineup[team.tactics.aceSlotIndex ?? 0];
        return (
          <div key={side} className={'duelist ' + side}>
            <div>
              <small>
                {mine ? '自クラブ' : '対戦相手'} ・ {club.shortName}
              </small>
              <strong>{club.name}</strong>
              <span>
                {rank(state, club)}　{TACTICAL_PRESETS[team.tactics.preset].label}
              </span>
            </div>
            <Portrait id={ace.characterId} size={112} side={side} animated />
          </div>
        );
      })}
      <em>VS</em>
    </div>
  );
}

function Starters({ team, state, engine }: Pick<CareerProps, 'state' | 'engine'> & { team: Club }) {
  const ownSide = state.pendingMatch?.userSide ?? 'A';
  const side = team.isUser ? ownSide : ownSide === 'A' ? 'B' : 'A';
  const matchTeam = state.pendingMatch?.config[side === 'A' ? 'teamA' : 'teamB'];
  return (
    <div className="starter-strip">
      {team.starters.map(({ playerId, characterId }, i) => {
        const player = matchTeam?.lineup[i]?.player ?? state.players[playerId].player;
        const profile = engine.evaluatePlayerForCharacter(player, characterId, state.activePatch);
        return (
          <div key={playerId} className="inline">
            <Portrait side={side} id={characterId} size={48} />
            <div>
              <b>
                {team.tactics.aceSlotIndex === i && <span className="gold">★ </span>}
                {player.handle}
              </b>
              <span>
                {CHARACTERS[characterId].name} ・ M{profile.characterMastery}
              </span>
              <small>OVR {fixed(profile.effectiveOvr)}</small>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function MatchDay({ match, ...props }: HomeProps & { match: PendingCareerMatch }) {
  const { state, career, runRound, startOfficial } = props;
  return (
    <section className="panel match-day">
      <div className="spread">
        <h2>
          <span className="eyebrow">NEXT MATCH</span>
          {match.stageLabel.startsWith('Div.') ? '国内リーグ ' : ''}
          {match.stageLabel}
        </h2>
        <div className="c-row">
          <b className="gold">勝利賞金 {money(match.prizeWin)}</b>
          <span>出場賞金 {money(match.prizeParticipation)}</span>
        </div>
      </div>
      <FaceOff state={state} match={match} />
      <h3>
        対戦相手のスタメン <small>OPPONENT LINEUP</small>
      </h3>
      <Starters {...props} team={state.clubs[match.opponentClubId]} />
      <div className="match-cta">
        <button className="primary" onClick={startOfficial}>
          <Radio size={19} />
          試合をリアルタイム観戦
        </button>
        <button onClick={() => runRound(() => career.simulateUserMatchNow())}>
          <FastForward size={17} />
          即シミュレート
        </button>
      </div>
    </section>
  );
}

function Offseason({ state, dispatch, career, club }: CareerProps) {
  return (
    <div className="c-stack">
      <section className="panel">
        <h2>
          <Trophy />
          オフシーズン総括
        </h2>
        {state.offseasonSummary && <Awards state={state} summary={state.offseasonSummary} />}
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

function Advance({ state, career, runRound }: HomeProps) {
  const bracket =
    state.phase === 'masters_cup' ? state.masters : state.phase === 'worlds' ? state.worlds : null;
  const played = bracket?.matches.some(
    (m) => m.homeClubId === state.userClubId || m.awayClubId === state.userClubId,
  );
  const playoff = state.fixtures.find((f) => f.competition === 'playoff' && f.season === state.season);
  return (
    <section className="panel">
      <small className="eyebrow">SEASON {state.season}</small>
      <h1>{phaseLabel(state)}</h1>
      <p>
        {played ? '自クラブの試合は終了しました。' : '今大会は自クラブの出場がありません。'}{' '}
        残りの試合をシミュレートします。
      </p>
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
      <button
        className="primary next-season"
        onClick={() => runRound(() => career.dispatch({ type: 'advance_non_user_phase' }))}
      >
        大会を進行する <ChevronRight size={16} />
      </button>
    </section>
  );
}

function SaveDialog({
  club,
  career,
  dispatch,
  notify,
  close,
  showTitle,
  replayStory,
}: HomeProps & { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(club.name);
  const [short, setShort] = useState(club.shortName);
  const [json, setJson] = useState('');
  const [reset, setReset] = useState(false);
  const valid = name.trim() && short.trim();
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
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
    <dialog className="post save-dialog" aria-label="セーブ・新規クラブ" ref={ref} onCancel={close}>
      <div className="spread result-header">
        <h2>
          <Save />
          セーブ・新規クラブ
        </h2>
        <button aria-label="閉じる" onClick={close}>
          <X size={16} />
        </button>
      </div>
      <div className="post-body">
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
            <input value={short} onChange={(e) => setShort(e.target.value)} maxLength={4} />
          </label>
        </div>
        {reset ? (
          <>
            <p className="down">現在のセーブを上書きし、Season 1 の Div.2 から開始します。</p>
            <button
              className="primary"
              disabled={!valid}
              onClick={() => {
                career.newCareer({ clubName: name.trim(), shortName: short.trim() });
                notify({ ok: true, message: '新しいクラブでキャリアを開始しました。' });
                close();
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
            if (result.ok) close();
          }}
        >
          JSONを読み込む
        </button>
        <div className="c-row cinema-links">
          <button onClick={showTitle}>
            <Home size={16} /> タイトル画面へ
          </button>
          <button onClick={replayStory}>
            <Clapperboard size={16} /> 導入ストーリーを見返す
          </button>
        </div>
      </div>
    </dialog>
  );
}

export function ClubHomeView(props: HomeProps) {
  const { state, club, openSquad } = props;
  const [save, setSave] = useState(false);
  return (
    <div className="career">
      <Overview {...props} />
      <div className="home-grid">
        <div className="c-stack">
          {state.phase === 'offseason' ? (
            <Offseason {...props} />
          ) : state.pendingMatch ? (
            <MatchDay {...props} match={state.pendingMatch} />
          ) : (
            <Advance {...props} />
          )}
          {state.incomingOffers.length > 0 && <Offers {...props} />}
          <section className="panel">
            <div className="spread">
              <h2>
                <Users />
                自クラブのスタメン <small>STARTING FOUR</small>
              </h2>
              <button onClick={openSquad}>
                編成を変更 <ChevronRight size={14} />
              </button>
            </div>
            <Starters {...props} team={club} />
          </section>
        </div>
        <aside className="c-stack">
          <Standings
            state={state}
            division={state.standings.div1.some((row) => row.isUser) ? 1 : 2}
            compact
          />
          <section className="panel">
            <div className="spread">
              <h2>
                <Newspaper />
                クラブニュース <small>NEWS</small>
              </h2>
              <button className="save-trigger" onClick={() => setSave(true)}>
                <Save size={14} />
                セーブ・新規クラブ
              </button>
            </div>
            <div className="club-news">
              {[...state.news]
                .sort((a, b) => b.id - a.id)
                .slice(0, 15)
                .map((n) => (
                  <div className="c-item" key={n.id}>
                    <small>
                      S{n.season} / {n.round}節
                    </small>
                    {n.text}
                  </div>
                ))}
              {!state.news.length && <p>新しいニュースはありません。</p>}
            </div>
          </section>
        </aside>
      </div>
      {save && <SaveDialog {...props} close={() => setSave(false)} />}
    </div>
  );
}
