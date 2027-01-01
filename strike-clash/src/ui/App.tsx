import { useEffect, useRef, useState } from 'react';
import { BookOpen, Radio, SlidersHorizontal, Users, Shield, Trophy, Search, Swords } from 'lucide-react';
import type { SportEngineApi } from '../shared/api';
import { cloneMatchConfig, SHOWCASE_SCENARIOS } from '../shared/presets';
import type { MatchConfig, TeamSide, TeamTactics } from '../shared/types';
import { StadiumAudio } from './audio';
import { SpectatorView } from './SpectatorView';
import { TeamLabView } from './TeamLabView';
import { RulesLabView, type BatchResult } from './RulesLabView';
import { EncyclopediaView } from './EncyclopediaView';

import type { CareerEngineApi } from '../shared/careerApi';
import type { CareerAction, CareerActionResult, PendingCareerMatch } from '../shared/careerTypes';
import { ClubHomeView } from './ClubHomeView';
import { SquadView } from './SquadView';
import { MarketClubView } from './MarketClubView';
import { WorldRecordsView } from './WorldRecordsView';
import { money, phaseLabel } from './careerCommon';
import { TitleScreen } from './TitleScreen';
import { StoryScreen } from './StoryScreen';
import '../styles/career.css';
import '../styles/cinema.css';

const tabs = [
  [Shield, 'クラブ経営'],
  [Users, '選手・戦術'],
  [Search, 'スカウト・経営'],
  [Trophy, 'リーグ・記録'],
  [Radio, '観戦・ラボ'],
] as const;
const labTabs = [
  [Swords, '自由試合観戦'],
  [Users, '編成ラボ'],
  [SlidersHorizontal, 'ルール＆検証ラボ'],
  [BookOpen, '競技・キャラ図鑑'],
] as const;
export function App({ engine, career }: { engine: SportEngineApi; career: CareerEngineApi }) {
  const [screen, setScreen] = useState<'title' | 'story' | 'app'>('title');
  const [hasEnteredApp, setHasEnteredApp] = useState(false);
  const [storyReplay, setStoryReplay] = useState(false);
  const [state, setState] = useState(() => career.getState());
  const [feedback, notify] = useState<CareerActionResult>();
  const [official, setOfficial] = useState<PendingCareerMatch>();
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
  const lab = { engine, draft, edit, watch };
  return (
    <>
      <header>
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
          <nav aria-label="メインナビゲーション">
            {tabs.map(([Icon, label], i) => (
              <button key={label} aria-current={tab === i ? 'page' : undefined} onClick={() => navigate(i)}>
                <Icon size={17} />
                {label}
              </button>
            ))}
          </nav>
          <span className="career-status">
            S{state.season} Div.{club.division} · {phaseLabel(state)} <b>{money(club.cash)}</b>
          </span>
        </div>
      </header>
      <main className="shell">
        {tab === 0 && (
          <ClubHomeView
            {...management}
            notify={notify}
            runRound={runRound}
            startOfficial={startOfficial}
            openSquad={() => navigate(1)}
            showTitle={showTitle}
            replayStory={() => openStory(true)}
          />
        )}
        {tab === 1 && <SquadView {...management} />}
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
              paused,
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
