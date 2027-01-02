import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AudioLines,
  ChartNoAxesColumn,
  CirclePlay,
  Dices,
  FastForward,
  Headset,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Route,
  Trophy,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import type { SportEngineApi } from '../shared/api';
import { CHARACTERS } from '../shared/characters';
import { SHOWCASE_SCENARIOS, TACTICAL_PRESETS } from '../shared/presets';
import type { MatchState, TeamSide, TeamTactics, UnitState } from '../shared/types';
import { ArenaCanvas, intents } from './ArenaCanvas';
import type { StadiumAudio } from './audio';
import { Crest, Meter, Portrait, roundedPossession, sides, TacticsEditor, type LabProps } from './common';
import { PostMatchModal } from './PostMatchModal';

export interface OfficialMatch {
  stageLabel: string;
  prizeWin: number;
  prizeParticipation: number;
  userSide: TeamSide;
  opponentName: string;
  onCommit: (finalState: MatchState) => void;
  onBackToClub: () => void;
}

interface Props {
  careerMatch?: OfficialMatch;
  engine: SportEngineApi;
  audio: StadiumAudio;
  scenario: string;
  watch: LabProps['watch'];
  restart: (seed: number) => void;
  coachTeam: (side: TeamSide, tactics: TeamTactics) => void;
  openLab: () => void;
  sound: boolean;
  toggleSound: () => void;
  overlay: boolean;
  setOverlay: (v: boolean) => void;
  speed: number;
  setSpeed: (v: number) => void;
  paused: boolean;
  setPaused: (v: boolean) => void;
}
function clock(sec: number, ot: boolean) {
  const n = Math.max(0, ot ? Math.floor(sec) : Math.ceil(sec));
  return [Math.floor(n / 60), n % 60].map((i) => String(i).padStart(2, '0')).join(':');
}

function ScoreBoard({ s }: { s: MatchState }) {
  return (
    <div className="scoreboard">
      {sides.map((side) => {
        const a = side === 'A',
          score = a ? s.scoreA : s.scoreB;
        return (
          <div key={side} className={'score-team ' + side}>
            <Crest side={side} />
            <div className="team-title">
              <small>
                TEAM {side} <span>/</span> {a ? s.teamAShort : s.teamBShort}
              </small>
              <strong>{a ? s.teamAName : s.teamBName}</strong>
            </div>
            <b key={score} className="score">
              {score}
            </b>
          </div>
        );
      })}
      <div className="clock">
        <small>{s.phase === 'finished' ? 'FULL TIME' : s.isOvertime ? 'OT ・ 延長' : 'MATCH TIME'}</small>
        <b>{clock(s.clockSec, s.isOvertime)}</b>
      </div>
    </div>
  );
}
function UnitCard({ u, ace, carrying }: { u: UnitState; ace: boolean; carrying: boolean }) {
  const cool = u.skillCooldown,
    ko = u.respawnTimer > 0;
  const mood = u.composure > 0.15 ? '好調' : u.composure < -0.15 ? '動揺' : '安定';
  return (
    <div className={'unit-card' + (carrying ? ' carrier' : '') + (ko ? ' ko' : '')}>
      <div className="unit-top">
        <div className="avatar">
          <Portrait id={u.characterId} side={u.team} size={44} />
        </div>
        <div className="unit-name">
          <strong>
            {ace && <i>★</i>}
            {u.playerHandle}
          </strong>
          <span>
            {CHARACTERS[u.characterId].name}
            <b title="キャラ熟練度">M{u.mastery}</b>
          </span>
        </div>
        <div className="unit-state">
          <b>{ko ? 'KO ' + u.respawnTimer.toFixed(1) : intents[u.aiIntent]}</b>
          <span data-mood={mood}>{mood}</span>
        </div>
      </div>
      <div className="gauges">
        <span>HP</span>
        <Meter value={u.hp / u.maxHp} color="#45e0a6" />
        <b>{Math.ceil(u.hp)}</b>
        <span>STA</span>
        <Meter value={u.stamina / u.maxStamina} color="#f6c75c" />
        <b>{Math.ceil(u.stamina)}</b>
        <span>SKL</span>
        <Meter
          value={cool <= 0 ? 1 : 1 - cool / u.skillMaxCooldown}
          color={cool <= 0 ? '#a992ff' : '#7b6cd9'}
        />
        <b className={cool <= 0 ? 'ready' : ''}>{cool <= 0 ? 'READY' : cool.toFixed(1) + 's'}</b>
      </div>
    </div>
  );
}
function Lineup({ s, side }: { s: MatchState; side: TeamSide }) {
  const tactic = side === 'A' ? s.teamATactics : s.teamBTactics;
  return (
    <section className={'lineup ' + side}>
      <div className="lineup-title spread">
        <strong>{side === 'A' ? s.teamAShort : s.teamBShort}</strong>
        <span>{TACTICAL_PRESETS[tactic.preset].label}</span>
      </div>
      {s.units
        .filter((u) => u.team === side)
        .map((u) => (
          <UnitCard
            key={u.id}
            u={u}
            ace={u.slotIndex === tactic.aceSlotIndex}
            carrying={u.id === s.ball.carrierId}
          />
        ))}
    </section>
  );
}
function LiveData({ s }: { s: MatchState }) {
  const { A, B } = s.teamStats;
  return (
    <div className="live-grid">
      <section className="panel">
        <h2>
          <ChartNoAxesColumn />
          チームスタッツ <small>TEAM STATS</small>
        </h2>
        <div className="mini-stats">
          {(
            [
              ['支配率', 'possessionPct'],
              ['シュート', 'shots'],
              ['パス成功', 'passesCompleted'],
              ['空中勝', 'aerialContestsWon'],
              ['奪取', 'steals'],
              ['K.O.', 'knockdownsDealt'],
            ] as const
          ).map(([label, key]) => {
            const [a, b] = key === 'possessionPct' ? roundedPossession(s.teamStats) : [A[key], B[key]];
            const suffix = key === 'possessionPct' ? '%' : '';
            return (
              <div key={key}>
                <span>{label}</span>
                <div className="spread">
                  <b className="A">
                    {a}
                    {suffix}
                  </b>
                  <b className="B">
                    {b}
                    {suffix}
                  </b>
                </div>
                <Meter value={a + b ? a / (a + b) : 0.5} />
              </div>
            );
          })}
        </div>
      </section>
      <section className="panel">
        <h2>
          <AudioLines />
          実況フィード <small>PLAY BY PLAY</small>
        </h2>
        <div className="feed" role="log">
          {[...s.events]
            .sort((a, b) => b.id - a.id)
            .map((event) => (
              <div key={event.id} className={event.team}>
                <time>{event.clockText}</time>
                <i />
                {event.text}
              </div>
            ))}
          {!s.events.length && (
            <div>
              <Radio size={14} />
              キックオフを待っています
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
export function SpectatorView(props: Props) {
  const {
    engine,
    audio,
    careerMatch,
    paused,
    setPaused,
    speed,
    setSpeed,
    sound,
    toggleSound,
    watch,
    restart,
    overlay,
    setOverlay,
  } = props;
  const [s, publish] = useState(() => engine.getMatchState());
  const [coach, setCoach] = useState<TeamSide | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const done = s.phase === 'finished';
  const drawer = useRef<HTMLElement>(null);
  const isOpen = !!coach && !done;
  useEffect(() => {
    if (isOpen) drawer.current?.scrollIntoView({ block: 'nearest' });
  }, [isOpen]);
  function newSeed() {
    restart((s.seed + 1 + Math.floor(Math.random() * 1e8)) % 2147483647);
  }
  function finish() {
    setCoach(null);
    publish(engine.simulateToEnd());
    setDismissed(false);
  }
  return (
    <div className={'spectator size-' + s.rules.teamSize}>
      <div className="match-tools spread">
        <div className="inline match-label">
          <span className={'live-tag' + (done || paused ? ' inactive' : '')}>
            <i />
            {done ? 'FT' : paused ? 'PAUSED' : 'LIVE'}
          </span>
          <b>
            {s.rules.teamSize} vs {s.rules.teamSize}
          </b>
          <span>{s.rules.matchDurationSec} 秒</span>
          <span>{s.rules.scoreLimit ? s.rules.scoreLimit + ' 点先取' : '得点上限なし'}</span>
        </div>
        {careerMatch ? (
          <div className="official-strip inline">
            <small>OFFICIAL MATCH</small>
            <b>{careerMatch.stageLabel}</b>
            <b className={careerMatch.userSide}>自クラブ TEAM {careerMatch.userSide}</b>
            <span>勝利賞金 ¥{careerMatch.prizeWin.toLocaleString()}万</span>
            <button onClick={careerMatch.onBackToClub}>クラブへ戻る（未確定）</button>
          </div>
        ) : (
          <div className="inline scenario-picker">
            <span className="seed">
              SEED <b>{s.seed}</b>
            </span>
            <select
              aria-label="ショーケースシナリオ"
              value={props.scenario}
              onChange={(e) => {
                const v = SHOWCASE_SCENARIOS.find((item) => item.id === e.target.value);
                if (v) watch(v.config, v.id);
              }}
            >
              <option value="" disabled>
                カスタムマッチ
              </option>
              {SHOWCASE_SCENARIOS.map((v) => (
                <option value={v.id} key={v.id}>
                  {v.title}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      <ScoreBoard s={s} />
      <div className="match-grid">
        <Lineup s={s} side="A" />
        <div className="arena-wrap">
          <ArenaCanvas {...{ engine, audio, paused, speed, publish }} showTacticalOverlay={overlay} />
          {paused && !done && (
            <span className="paused">
              <Pause size={13} fill="currentColor" />
              一時停止中
            </span>
          )}
          {done && (
            <button className="primary results" onClick={() => setDismissed(false)}>
              <Trophy size={18} />
              試合結果を見る
            </button>
          )}
        </div>
        <Lineup s={s} side="B" />
      </div>
      <div className="controls">
        <div className="inline">
          <button
            className="primary play"
            disabled={done}
            aria-label={paused ? '再生' : '一時停止'}
            title={paused ? '再生' : '一時停止'}
            onClick={() => setPaused(!paused)}
          >
            {paused ? <Play fill="currentColor" /> : <Pause fill="currentColor" />}
          </button>
          <div className="segments" aria-label="再生速度">
            {[0.5, 1, 2, 4].map((v) => (
              <button key={v} aria-pressed={speed === v} onClick={() => setSpeed(v)}>
                {v}x
              </button>
            ))}
          </div>
        </div>
        <div className="inline restarts">
          {!careerMatch && (
            <>
              <button onClick={() => restart(s.seed)}>
                <RotateCcw />
                同シード再開
              </button>
              <button onClick={newSeed}>
                <Dices />
                新シード
              </button>
            </>
          )}
          {done && careerMatch && dismissed && (
            <button className="primary commit" onClick={() => careerMatch.onCommit(s)}>
              <Trophy />
              試合結果を確定して経営へ戻る
            </button>
          )}
          {done ? (
            <button onClick={() => setDismissed(false)}>
              <CirclePlay />
              試合結果
            </button>
          ) : (
            <button onClick={finish}>
              <FastForward />
              結果まで早送り
            </button>
          )}
        </div>
        <div className="inline switches">
          <button aria-pressed={overlay} onClick={() => setOverlay(!overlay)}>
            <Route />
            戦術オーバーレイ
          </button>
          <button
            disabled={done}
            aria-expanded={!!coach}
            className="coach-btn"
            onClick={() => setCoach(coach ? null : (careerMatch?.userSide ?? 'A'))}
          >
            <Headset />
            ライブ監督指示
          </button>
          <button
            title={sound ? '効果音をミュート' : '効果音をオン'}
            aria-label="効果音"
            aria-pressed={sound}
            onClick={toggleSound}
          >
            {sound ? <Volume2 /> : <VolumeX />}SFX
          </button>
        </div>
      </div>
      {coach && !done && (
        <section ref={drawer} className={'panel coach ' + coach}>
          <div className="spread">
            <h2>
              <Activity />
              ライブ監督指示
            </h2>
            <div className="inline">
              {(careerMatch ? [careerMatch.userSide] : sides).map((side) => (
                <button key={side} aria-pressed={coach === side} onClick={() => setCoach(side)}>
                  TEAM {side}
                </button>
              ))}
              <button aria-label="指示を閉じる" onClick={() => setCoach(null)}>
                <X size={16} />
              </button>
            </div>
          </div>
          <TacticsEditor
            characters={s.units.filter((u) => u.team === coach).map((u) => u.characterId)}
            tactics={coach === 'A' ? s.teamATactics : s.teamBTactics}
            handles={s.units.filter((u) => u.team === coach).map((u) => u.playerHandle)}
            change={(v) => {
              props.coachTeam(coach, v);
              publish(engine.getMatchState());
            }}
          />
          <p className="inline">
            <Zap size={13} />
            変更は進行中の試合に即時反映されます。
          </p>
        </section>
      )}
      <LiveData s={s} />
      {done && !dismissed && (
        <PostMatchModal
          s={s}
          careerMatch={careerMatch}
          close={() => setDismissed(true)}
          replay={() => restart(s.seed)}
          rematch={newSeed}
          edit={props.openLab}
        />
      )}
    </div>
  );
}
