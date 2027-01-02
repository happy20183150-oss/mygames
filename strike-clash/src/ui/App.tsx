import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Radio,
  SlidersHorizontal,
  Users,
  Settings,
  Wallet,
  TrendingUp,
  CalendarDays,
  Trophy,
  Search,
  Swords,
} from 'lucide-react';
import type { SportEngineApi } from '../shared/api';
import { cloneMatchConfig, SHOWCASE_SCENARIOS } from '../shared/presets';
import type { MatchConfig, TeamSide, TeamTactics } from '../shared/types';
import { StadiumAudio } from './audio';
import type { BatchResult } from './RulesLabView';

import type { CareerEngineApi } from '../shared/careerApi';
import type { CareerAction, CareerActionResult, PendingCareerMatch } from '../shared/careerTypes';
import { ClubHomeView, SaveDialog } from './ClubHomeView';
import { SquadView } from './SquadView';
import { money, phaseLabel, ClubBadge } from './careerCommon';
import { TitleScreen } from './TitleScreen';
import { StoryScreen } from './StoryScreen';
import '../styles/career.css';
import '../styles/cinema.css';

const SpectatorView = lazy(() => import('./SpectatorView').then((m) => ({ default: m.SpectatorView })));
const TeamLabView = lazy(() => import('./TeamLabView').then((m) => ({ default: m.TeamLabView })));
const RulesLabView = lazy(() => import('./RulesLabView').then((m) => ({ default: m.RulesLabView })));
const EncyclopediaView = lazy(() =>
  import('./EncyclopediaView').then((m) => ({ default: m.EncyclopediaView })),
);

const MarketClubView = lazy(() => import('./MarketClubView').then((m) => ({ default: m.MarketClubView })));
const WorldRecordsView = lazy(() =>
  import('./WorldRecordsView').then((m) => ({ default: m.WorldRecordsView })),
);
const tabs = [
  [CalendarDays, '日程進行'],
  [Users, 'チーム編成・育成'],
  [Search, 'スカウト・交渉'],
  [Trophy, 'リーグ・大会・記録'],
  [Radio, '観戦・ラボ'],
] as const;
const labTabs = [
  [Swords, 'リアルタイム観戦'],
  [Users, '編成・戦術ラボ'],
  [SlidersHorizontal, 'ルール・検証'],
  [BookOpen, 'キャラ図鑑'],
] as const;
export function App({ engine, career }: { engine: SportEngineApi; career: CareerEngineApi }) {
  const [screen, setScreen] = useState<'title' | 'story' | 'app'>('title');
  const [hasEnteredApp, setHasEnteredApp] = useState(false);
  const [storyReplay, setStoryReplay] = useState(false);
  const [state, setState] = useState(() => career.getState());
  const [feedback, notify] = useState<CareerActionResult>();
  const [official, setOfficial] = useState<PendingCareerMatch>();
  const [system, setSystem] = useState(false);
  const [focusPlayer, setFocusPlayer] = useState<string>();
  const [labTab, setLabTab] = useState(0);
  const sandbox = useRef<MatchConfig | null>(null);
  const toast = useRef<HTMLDivElement>(null);
  const progress = useRef<HTMLDialogElement>(null);
  // Give the browser time to display the lock before the synchronous round simulation.
  function runRound(action: () => CareerActionResult) {
    const dialog = progress.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    window.setTimeout(() => {
      if (!dialog.isConnected) return;
      try {
        const result = action();
        notify(result);
        if (result.ok && official) navigate(0);
      } finally {
        dialog.close();
      }
    }, 50);
  }
  useEffect(() => career.subscribe((next) => setState({ ...next })), [career]);
  useEffect(() => {
    if (!feedback) return;
    // A manual popover also stays visible over the save and post-match dialogs.
    toast.current?.showPopover?.();
    const timeout = window.setTimeout(() => notify(undefined), 3200);
    return () => window.clearTimeout(timeout);
  }, [feedback]);
  function dispatch(action: CareerAction) {
    const result = career.dispatch(action);
    notify(result);
    return result;
  }
  const club = state.clubs[state.userClubId];
  const management = { state, club, career, engine, dispatch };
  const [tab, setTab] = useState(0);
  const [draft, setDraft] = useState(() => engine.getMatchConfig());
  const [batch, setBatch] = useState<BatchResult>();
  const [scenario, setScenario] = useState(
    () => SHOWCASE_SCENARIOS.find((v) => JSON.stringify(v.config) === JSON.stringify(draft))?.id ?? '',
  );
  const [revision, setRevision] = useState(0);
  const [audio] = useState(() => new StadiumAudio());
  const [sound, setSound] = useState(false);
  const [overlay, setOverlay] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [paused, setPaused] = useState(false);
  useEffect(() => () => audio.close(), [audio]);
  const navigate = (n: number) => {
    if (official && n !== 4) {
      if (sandbox.current) engine.loadMatch(sandbox.current);
      sandbox.current = null;
      setOfficial(undefined);
      setPaused(false);
      audio.reset();
    }
    setFocusPlayer(undefined);
    setTab(n);
    window.scrollTo(0, 0);
  };
  function edit(fn: (c: MatchConfig) => void) {
    setDraft((prev) => {
      const c = cloneMatchConfig(prev);
      fn(c);
      return c;
    });
  }
  function startOfficial() {
    const prior = engine.getMatchConfig();
    const match = career.prepareUserMatch();
    if (!match) {
      notify({ ok: false, message: '現在、観戦できる公式戦はありません。' });
      return;
    }
    sandbox.current = prior;
    notify(undefined);
    setOfficial(match);
    begin();
  }
  function begin() {
    audio.reset();
    setRevision((n) => n + 1);
    setPaused(false);
    setLabTab(0);
    navigate(4);
  }
  function watch(config: MatchConfig, id = '') {
    engine.loadMatch(cloneMatchConfig(config));
    setDraft(engine.getMatchConfig());
    setScenario(id);
    begin();
  }
  function coachTeam(side: TeamSide, tactics: TeamTactics) {
    if (official) {
      if (side === official.userSide) engine.updateTeamTactics(side, tactics);
      return;
    }
    const key = side === 'A' ? 'teamA' : 'teamB';
    const live = engine.getMatchConfig();
    engine.updateTeamTactics(side, tactics);
    // Keep an untouched lineup in sync without replacing separate lab experiments.
    if (JSON.stringify(live[key]) === JSON.stringify(draft[key])) {
      const current = engine.getMatchConfig()[key].tactics;
      edit((c) => {
        c[key].tactics = current;
      });
    }
  }
  function restart(seed: number) {
    engine.restartMatch(seed);
    edit((c) => {
      c.seed = seed;
    });
    begin();
  }
  function showTitle() {
    navigate(official ? 0 : tab);
    notify(undefined);
    setScreen('title');
  }
  function openStory(replay: boolean) {
    notify(undefined);
    setStoryReplay(replay);
    setScreen('story');
    window.scrollTo(0, 0);
  }
  function enterApp(destination: number) {
    setState(career.getState());
    setHasEnteredApp(true);
    setScreen('app');
    navigate(destination);
  }
  function startCareer(options?: Parameters<CareerEngineApi['newCareer']>[0]) {
    if (options) career.newCareer(options);
    else career.newCareer();
    enterApp(0);
  }
  if (screen === 'title') {
    return (
      <TitleScreen
        canResume={hasEnteredApp}
        onResume={() => enterApp(tab)}
        onContinue={(json) => {
          const result = career.importSave(json);
          if (result.ok) enterApp(0);
          return result;
        }}
        onNew={() => openStory(false)}
        onQuickStart={() => startCareer()}
        onSandbox={() => {
          setLabTab(0);
          enterApp(4);
        }}
      />
    );
  }
  if (screen === 'story') {
    return (
      <StoryScreen
        replay={storyReplay}
        onExit={() => (storyReplay ? enterApp(tab) : showTitle())}
        onStart={startCareer}
      />
    );
  }
  const forecast = career.getFinanceForecast();
  const alerts = state.incomingOffers.length + state.freeScoutsLeft;
  const lab = { engine, draft, edit, watch };
  return (
    <>
      <div
        className="dome"
        aria-hidden="true"
        style={{ backgroundImage: "url('./art/story-01-arena.png')" }}
      />
      <header className="broadcast">
        <div className="shell navbar">
          <button className="brand" onClick={showTitle} title="タイトル画面へ">
            <svg viewBox="0 0 50 42" aria-hidden="true">
              <path fill="#22d3ee" d="M10 4H47L39 13H26L22 18H42L19 41L25 26H4L18 11H5Z" />
              <path fill="#fff" d="M0 16H11L6 22H0ZM1 30H19L15 36H6Z" />
            </svg>
            <span>
              STRIKE <em>CLASH</em>
            </span>
          </button>
          <div className="club-identity">
            <ClubBadge club={club} />
            <strong title={club.name}>{club.name}</strong>
            <small>
              S{state.season}　Div.{club.division}　{phaseLabel(state)}
            </small>
          </div>
          <div className="resources">
            <span>
              <Wallet size={15} /> 資金 <b className={forecast.inDebt ? 'down' : ''}>{money(club.cash)}</b>
            </span>
            <span>
              <TrendingUp size={15} /> 1節収支{' '}
              <b className={forecast.perRoundNet < 0 ? 'down' : 'up'}>{money(forecast.perRoundNet, true)}</b>
            </span>
            <span
              title={`国内優勝 ${club.titlesDomestic} ・ Masters ${club.titlesMasters} ・ 世界 ${club.titlesWorlds}`}
            >
              <Trophy size={15} /> 評判 <b className="gold">{club.reputation}</b>
            </span>
            {forecast.transferFrozen && <b className="down">移籍凍結中</b>}
          </div>
        </div>
        <div className="ribbon">
          <nav className="shell" aria-label="メインナビゲーション">
            {tabs.map(([Icon, label], i) => (
              <button key={label} aria-current={tab === i ? 'page' : undefined} onClick={() => navigate(i)}>
                <Icon size={17} />
                {label}
                {i === 2 && alerts > 0 && (
                  <span
                    aria-hidden="true"
                    className="alert-dot"
                    title={`オファー ${state.incomingOffers.length}件 ・ 無料調査 ${state.freeScoutsLeft}回`}
                  >
                    {alerts}
                  </span>
                )}
              </button>
            ))}
            <button aria-haspopup="dialog" onClick={() => setSystem(true)}>
              <Settings size={17} /> システム
            </button>
          </nav>
        </div>
      </header>
      {system && (
        <SaveDialog
          {...management}
          notify={notify}
          close={() => setSystem(false)}
          resetView={() => {
            setSystem(false);
            navigate(0);
          }}
          showTitle={() => {
            setSystem(false);
            showTitle();
          }}
          replayStory={() => {
            setSystem(false);
            if (official) navigate(0);
            openStory(true);
          }}
        />
      )}
      <main className="shell">
        {tab === 0 && (
          <ClubHomeView
            {...management}
            runRound={runRound}
            startOfficial={startOfficial}
            openSquad={(id) => {
              navigate(1);
              setFocusPlayer(id);
            }}
            openMarket={() => navigate(2)}
          />
        )}
        {tab === 1 && <SquadView {...management} initialPlayer={focusPlayer} />}
        <Suspense
          fallback={
            <div className="panel career" role="status">
              データを読み込み中…
            </div>
          }
        >
          {tab === 2 && <MarketClubView {...management} />}
          {tab === 3 && <WorldRecordsView {...management} />}
          {tab === 4 && !official && (
            <div className="career-tabs sandbox-tabs" aria-label="自由試合とラボ">
              {labTabs.map(([Icon, label], i) => (
                <button key={label} aria-pressed={labTab === i} onClick={() => setLabTab(i)}>
                  <Icon size={15} />
                  {label}
                </button>
              ))}
            </div>
          )}
          {tab === 4 && labTab === 0 && (
            <SpectatorView
              key={revision}
              careerMatch={
                official && {
                  ...official,
                  onBackToClub: () => navigate(0),
                  onCommit: (finalState) => runRound(() => career.commitUserMatchResult(finalState)),
                }
              }
              {...{
                engine,
                scenario,
                watch,
                restart,
                coachTeam,
                audio,
                sound,
                speed,
                setSpeed,
                paused: paused || system,
                setPaused,
                overlay,
                setOverlay,
              }}
              toggleSound={() => setSound(audio.toggle(!sound))}
              openLab={() => setLabTab(1)}
            />
          )}
          {tab === 4 && labTab === 1 && (
            <TeamLabView {...lab} load={(config) => setDraft(cloneMatchConfig(config))} />
          )}
          {tab === 4 && labTab === 2 && <RulesLabView {...lab} batch={batch} setBatch={setBatch} />}
          {tab === 4 && labTab === 3 && <EncyclopediaView engine={engine} />}
        </Suspense>
      </main>
      <dialog
        ref={progress}
        className="panel round-progress"
        aria-label="公式戦を集計中"
        onCancel={(e) => e.preventDefault()}
      >
        <small className="eyebrow">OFFICIAL MATCH</small>
        <strong>公式戦をシミュレート中…</strong>
        <progress aria-label="試合結果を集計中" />
      </dialog>
      {feedback && (
        <div
          ref={toast}
          role="status"
          popover="manual"
          className={'career-toast ' + (feedback.ok ? 'up' : 'down')}
        >
          {feedback.message}
        </div>
      )}
    </>
  );
}
