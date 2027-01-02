import { useState } from 'react';
import {
  Crosshair,
  Dumbbell,
  Star,
  Users,
  Shield,
  Swords,
  Brain,
  Bed,
  Check,
  ArrowRightLeft,
  Waypoints,
  ChevronRight,
} from 'lucide-react';
import type { CareerPlayer, TrainingFocus, CareerPlayerStats } from '../shared/careerTypes';
import type { CharacterId, TacticalRole } from '../shared/types';
import { CHARACTER_IDS, CHARACTERS } from '../shared/characters';
import { computeBaseOvr } from '../shared/presets';
import { fixed, Meter, TacticsEditor } from './common';
import {
  ContractActions,
  growth,
  money,
  roles,
  RolePill,
  StatHexRadar,
  Condition,
  RatingBox,
  FormationPitch,
  getCharArt,
  bestCharacter,
  matchPlayer,
  type CareerProps,
} from './careerCommon';

const trainingLabels: Record<TrainingFocus, string> = {
  balanced: '総合',
  mechanics: 'エイム・反応',
  tactics: '戦術・連携',
  mental: 'メンタル',
  character: 'キャラ別特訓',
  rest: '休養',
};
const icons = {
  balanced: Shield,
  mechanics: Crosshair,
  tactics: Waypoints,
  mental: Brain,
  character: Swords,
  rest: Bed,
};
const traits = {
  clutch: '勝負強い',
  lone_wolf: '一匹狼',
  captain: 'キャプテン',
  specialist: 'スペシャリスト',
  hot_blooded: '熱血',
  calm: '冷静',
};
const stats: [keyof CareerPlayerStats, string][] = [
  ['matches', '出場'],
  ['wins', '勝利'],
  ['goals', '得点'],
  ['assists', 'アシスト'],
  ['mvpCount', 'MVP'],
  ['totalMvpScore', 'MVP点'],
  ['volleyGoals', 'ボレー得点'],
  ['volleyShots', 'ボレー試行'],
  ['aerialWins', '空中勝'],
  ['flyPassesCompleted', 'フライ成功'],
  ['steals', '奪取'],
  ['saves', 'セーブ'],
  ['knockdowns', 'K.O.'],
];

function Fatigue({ p }: { p: CareerPlayer }) {
  return (
    <span className="fatigue">
      疲労 <Meter value={p.fatigue / 100} color={p.fatigue >= 70 ? 'var(--coral)' : '#34d399'} />
      {Math.round(p.fatigue)}
    </span>
  );
}

function Training({ p, dispatch }: { p: CareerPlayer; dispatch: CareerProps['dispatch'] }) {
  const { training } = p;
  function train(change: Partial<typeof training>) {
    dispatch({ type: 'set_player_training', playerId: p.id, training: { ...training, ...change } });
  }
  return (
    <section className="programs">
      <h3>
        <Dumbbell />
        個別トレーニング <small>TRAINING</small>
      </h3>
      <div className="six training-deck" role="group" aria-label="個別トレーニング">
        {(Object.keys(trainingLabels) as TrainingFocus[]).map((focus) => {
          const Icon = icons[focus],
            active = training.focus === focus;
          return (
            <button key={focus} aria-pressed={active} onClick={() => train({ focus })}>
              <Icon size={22} />
              {trainingLabels[focus]}
              {active && <Check className="check" size={13} />}
            </button>
          );
        })}
      </div>
      {training.focus === 'character' && (
        <div className="six train-picker" role="group" aria-label="特訓キャラ">
          {CHARACTER_IDS.map((id) => (
            <button
              key={id}
              aria-pressed={training.targetCharacterId === id}
              onClick={() => train({ targetCharacterId: id })}
            >
              <img src={getCharArt(id)} alt="" />
              {CHARACTERS[id].name}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

function PlayerDetail({ p, club, state, engine, career, dispatch }: CareerProps & { p: CareerPlayer }) {
  const { player, id, training } = p;
  const slotIndex = club.starters.findIndex((s) => s.playerId === id);
  const slot = club.starters[slotIndex];
  const active =
    slot?.characterId ??
    (training.focus === 'character' ? training.targetCharacterId : bestCharacter(player));
  const character = CHARACTERS[active];
  const evaluate = (char: CharacterId) =>
    engine.evaluatePlayerForCharacter(matchPlayer(state, p), char, state.activePatch);
  const profile = evaluate(active),
    base = computeBaseOvr(player),
    delta = Math.round(profile.effectiveOvr) - Math.round(base);
  const market = career.getPlayerMarketInfo(id);
  function assign(characterId: CharacterId) {
    if (slot) dispatch({ type: 'set_slot_character', slotIndex, characterId });
    else
      dispatch({
        type: 'set_player_training',
        playerId: id,
        training: { focus: 'character', targetCharacterId: characterId },
      });
  }
  return (
    <section className="panel dossier">
      <div className="hero-sheet">
        <img key={active} className="fighter-art" src={getCharArt(active)} alt={character.name} />
        <div className="identity">
          <div className="inline">
            <h1>{player.handle}</h1>
            <Condition fatigue={p.fatigue} />
            <b>
              {player.name} ・ {player.age}歳
            </b>
          </div>
          <div className="c-row">
            <span className="chip">{traits[player.trait]}</span>
            <span className="chip">{growth[player.growthCurve]}</span>
            潜在能力 <RatingBox value={player.potential} />
            <Fatigue p={p} />
          </div>
          <div className="overall">
            基礎 <RatingBox value={base} />
            <ChevronRight size={16} /> 実効 OVR <RatingBox value={profile.effectiveOvr} />
            <b className={delta < 0 ? 'chip down' : 'chip up'}>
              {delta > 0 ? '+' : ''}
              {delta}
            </b>
          </div>
          <StatHexRadar player={player} profile={profile} />
        </div>
        <div className="char-name" style={{ color: character.primaryColor }}>
          <small>{slot ? '使用中' : training.focus === 'character' ? '特訓中' : '得意キャラ'}</small>
          {character.name}
        </div>
      </div>
      <div className="sheet-tools">
        <h3>
          <Swords />
          キャラ熟練度 <small>{slot ? '選択して使用キャラを変更' : '選択して特訓を開始'}</small>
        </h3>
        <div className="six mastery" role="group" aria-label="キャラ熟練度">
          {CHARACTER_IDS.map((cid) => {
            const c = CHARACTERS[cid],
              chosen = slot ? cid === active : training.focus === 'character' && cid === active;
            return (
              <button
                key={cid}
                aria-pressed={chosen}
                onClick={() => assign(cid)}
                style={{ borderTopColor: c.primaryColor }}
              >
                <img src={getCharArt(cid)} alt="" />
                <RatingBox value={player.mastery[cid]} />
                <span>{c.name}</span>
                <small>
                  {chosen ? (slot ? '使用中' : '特訓中') + ' ' : ''}OVR{' '}
                  {Math.round(evaluate(cid).effectiveOvr)}
                </small>
              </button>
            );
          })}
        </div>
        <Training p={p} dispatch={dispatch} />
        <div className="record-chips">
          {(['seasonStats', 'careerStats'] as const).map((key) => (
            <div key={key}>
              <b>{key === 'seasonStats' ? '今季' : '通算'}</b>
              {(['matches', 'goals', 'assists', 'knockdowns', 'mvpCount'] as const).map((k, i) => (
                <span key={k}>
                  {['試合', 'ゴール', 'アシスト', 'K.O.', 'MVP'][i]} <b>{p[key][k]}</b>
                </span>
              ))}
            </div>
          ))}
        </div>
        <details className="contract">
          <summary>
            契約更新・売却・放出　残り{player.contractYears}年 ・ 年俸 {money(player.salary)}
          </summary>
          <div className="spread">
            <span>更新年俸 {market ? money(market.renewalSalary) : '—'}</span>
            <ContractActions dispatch={dispatch} playerId={id} />
          </div>
          <div className="spread c-item">
            <span>市場価値 {market ? money(market.marketValue) : '—'}</span>
            <button onClick={() => dispatch({ type: 'sell_player', playerId: id })}>
              売却 {market && money(market.sellPrice)}
            </button>
          </div>
        </details>
        <details>
          <summary>プロフィール・詳細成績・移籍履歴</summary>
          <p>{player.bio}</p>
          <table>
            <thead>
              <tr>
                <th>項目</th>
                <th>今季</th>
                <th>通算</th>
              </tr>
            </thead>
            <tbody>
              {stats.map(([key, name]) => (
                <tr key={key}>
                  <td>{name}</td>
                  {[p.seasonStats, p.careerStats].map((s, i) => (
                    <td key={i}>{key === 'totalMvpScore' ? fixed(s[key]) : s[key]}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <h3>移籍履歴</h3>
          {p.transferHistory.map((r, i) => (
            <p key={i}>
              S{r.season} 第{r.round}節　{r.fromClubName} → {r.toClubName} ・ {money(r.fee)}
            </p>
          ))}
          {!p.transferHistory.length && <p>移籍歴はありません。</p>}
        </details>
      </div>
    </section>
  );
}

export function SquadView(props: CareerProps & { initialPlayer?: string }) {
  const { club, state, engine, dispatch } = props;
  const [mode, setMode] = useState(0);
  const [selected, select] = useState(props.initialPlayer ?? club.starters[0].playerId);
  const [armed, setArmed] = useState(false);
  const starters = club.starters.map((s) => state.players[s.playerId]);
  const bench = club.rosterIds.map((id) => state.players[id]).filter((p) => !starters.includes(p));
  const p = club.rosterIds.includes(selected) ? state.players[selected] : starters[0];
  const slotIndex = starters.indexOf(p),
    slot = club.starters[slotIndex],
    ace = club.tactics.aceSlotIndex === slotIndex;
  const swapping = armed && selected === p.id;
  function swap(playerId: string, index: number) {
    if (dispatch({ type: 'set_starter_slot', slotIndex: index, playerId }).ok) {
      select(playerId);
      setArmed(false);
    }
  }
  function choose(id: string, index: number) {
    if (mode) {
      select(id);
      setMode(0);
      return;
    }
    if (swapping && id !== p.id) swap(p.id, index);
    else {
      select(id);
      setArmed(false);
    }
  }
  return (
    <div className="career squad-screen">
      <div className="career-tabs">
        {['編成・育成', 'チーム戦術'].map((label, i) => (
          <button
            key={label}
            aria-pressed={mode === i}
            onClick={() => {
              setMode(i);
              setArmed(false);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="squad-grid">
        <section className="panel squad-lineup">
          <div className="spread">
            <h2>
              <Users />
              先発メンバー <small>STARTING FOUR</small>
            </h2>
            {!mode && (
              <button className="swap-arm" aria-pressed={swapping} onClick={() => setArmed(!swapping)}>
                <ArrowRightLeft size={14} />
                {swapping ? '交代をキャンセル' : slot ? '選手入替' : 'スタメンと交代'}
              </button>
            )}
          </div>
          <FormationPitch {...props} selected={p.id} choose={choose} swap={swapping} />
          {!mode && (
            <>
              {swapping ? (
                <div className="swap-hint">
                  {p.player.handle}　入替先を選択 ・ {slot ? '先発または控え' : '先発'}をクリック
                </div>
              ) : slot ? (
                <div className="role-bar" role="group" aria-label="役割">
                  {(Object.keys(roles) as TacticalRole[]).map((role) => (
                    <button
                      key={role}
                      aria-pressed={slot.role === role}
                      title={roles[role][1]}
                      onClick={() => dispatch({ type: 'set_slot_role', slotIndex, role })}
                    >
                      <RolePill role={role} />
                    </button>
                  ))}
                  <button
                    aria-pressed={ace}
                    onClick={() =>
                      dispatch({
                        type: 'update_user_tactics',
                        tactics: { aceSlotIndex: ace ? null : slotIndex },
                      })
                    }
                  >
                    <Star size={14} fill={ace ? 'currentColor' : 'none'} />
                    エース指定
                  </button>
                </div>
              ) : (
                <p>「スタメンと交代」で入替先を選択できます。</p>
              )}
              <h3>
                控え選手 <small>BENCH ・ {bench.length}</small>
              </h3>
              {bench.map((r) => {
                const best = bestCharacter(r.player),
                  profile = engine.evaluatePlayerForCharacter(r.player, best, state.activePatch);
                return (
                  <button
                    key={r.id}
                    className="reserve"
                    aria-pressed={r === p}
                    onClick={() => {
                      if (swapping && slot) swap(r.id, slotIndex);
                      else {
                        select(r.id);
                        setArmed(r !== p || !swapping);
                      }
                    }}
                  >
                    <RatingBox value={profile.effectiveOvr} />
                    <b>{r.player.handle}</b>
                    <span style={{ color: CHARACTERS[best].primaryColor }}>{CHARACTERS[best].name}</span>
                    <Condition fatigue={r.fatigue} />
                    <Fatigue p={r} />
                    <span className="chip">
                      {swapping && slot ? '交代' : trainingLabels[r.training.focus]}
                    </span>
                  </button>
                );
              })}
              {!bench.length && <p>控え選手はいません。</p>}
            </>
          )}
        </section>
        {mode ? (
          <section className="panel tactic-board">
            <h2>
              <Crosshair />
              チーム戦術 <small>GAME PLAN</small>
            </h2>
            <TacticsEditor
              tactics={club.tactics}
              characters={club.starters.map((s) => s.characterId)}
              handles={starters.map((r) => r.player.handle)}
              change={(tactics) => dispatch({ type: 'update_user_tactics', tactics })}
            />
          </section>
        ) : (
          <PlayerDetail key={p.id} {...props} p={p} />
        )}
      </div>
    </div>
  );
}
