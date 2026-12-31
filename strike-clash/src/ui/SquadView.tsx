import { useState } from 'react';
import { Crosshair, Dumbbell, Star, Users } from 'lucide-react';
import type { CareerPlayer, TrainingFocus, CareerPlayerStats } from '../shared/careerTypes';
import type { CharacterId, TacticalRole } from '../shared/types';
import { CHARACTER_IDS, CHARACTERS } from '../shared/characters';
import { fixed, Meter, Portrait, TacticsEditor } from './common';
import { ContractActions, growth, money, Ratings, type CareerProps } from './careerCommon';

const trainingLabels: Record<TrainingFocus, string> = {
  balanced: '総合',
  mechanics: 'エイム・反応',
  tactics: '戦術・連携',
  mental: 'メンタル',
  character: 'キャラ別特訓',
  rest: '休養',
};
const roles = {
  auto: '自動',
  striker: 'ストライカー',
  playmaker: '司令塔',
  enforcer: 'ブレイカー',
  sweeper: '守護役',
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

function PlayerCard({
  p,
  selected,
  select,
  club,
  state,
  engine,
}: CareerProps & { p: CareerPlayer; selected: boolean; select: () => void }) {
  const index = club.starters.findIndex((s) => s.playerId === p.id);
  const slot = club.starters[index];
  const id = slot?.characterId ?? p.favoriteCharacterId;
  const profile = engine.evaluatePlayerForCharacter(p.player, id, state.activePatch);
  const { player, training } = p;
  return (
    <button className="squad-card" aria-pressed={selected} onClick={select}>
      <span className="spread">
        <small>{slot ? 'SLOT 0' + (index + 1) + ' ・ ' + roles[slot.role] : 'BENCH'}</small>
        {index === club.tactics.aceSlotIndex && <b className="gold">★ ACE</b>}
      </span>
      <span className="inline">
        <Portrait id={id} size={48} />
        <span>
          <strong>{player.handle}</strong>
          <span className="squad-age">
            {player.age}歳 · {CHARACTERS[id].name}
          </span>
        </span>
      </span>
      <span className="spread">
        <span>
          基礎 OVR <b>{fixed(profile.baseOvr)}</b>
        </span>
        <b className="gold">M{profile.characterMastery}</b>
      </span>
      <span className="spread">
        実効 OVR <strong className="c-cyan">{fixed(profile.effectiveOvr)}</strong>
      </span>
      <span className="fatigue">
        疲労 <Meter value={p.fatigue / 100} color={p.fatigue >= 70 ? 'var(--coral)' : '#34d399'} />
        {Math.round(p.fatigue)}
      </span>
      <span>
        残り{player.contractYears}年 ・ 年俸 {money(player.salary)}
      </span>
      <span className="chip">
        {trainingLabels[training.focus]}
        {training.focus === 'character' && ' / ' + CHARACTERS[training.targetCharacterId].name}
      </span>
    </button>
  );
}

function PlayerDetail({ p, career, dispatch }: CareerProps & { p: CareerPlayer }) {
  const { player, id, training } = p;
  const market = career.getPlayerMarketInfo(id);
  function train(change: Partial<typeof training>) {
    dispatch({ type: 'set_player_training', playerId: id, training: { ...training, ...change } });
  }
  return (
    <section className="panel">
      <h2>
        <Dumbbell />
        {player.handle}{' '}
        <small>
          {player.name} ・ {player.age}歳
        </small>
      </h2>
      <div className="c-row">
        <b className="gold">潜在能力 {player.potential}</b>
        <span className="chip">{growth[player.growthCurve]}</span>
        <span className="chip">{traits[player.trait]}</span>
      </div>
      <p>{player.bio}</p>
      <div className="training-box">
        <div className="c-two">
          <label>
            個別トレーニング
            <select
              value={training.focus}
              onChange={(e) => train({ focus: e.target.value as TrainingFocus })}
            >
              {Object.entries(trainingLabels).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {training.focus === 'character' && (
            <label>
              特訓キャラ
              <select
                value={training.targetCharacterId}
                onChange={(e) => train({ targetCharacterId: e.target.value as CharacterId })}
              >
                {CHARACTER_IDS.map((cid) => (
                  <option key={cid} value={cid}>
                    {CHARACTERS[cid].name} ・ M{player.mastery[cid]}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <p>基礎 OVR が低くても、キャラ別特訓で熟練度を磨けばエースを狙えます。</p>
      </div>
      <div className="c-two">
        <div>
          <h3>基礎能力</h3>
          <Ratings player={player} />
        </div>
        <div>
          <h3>キャラ熟練度</h3>
          <Ratings player={player} mastery />
        </div>
      </div>
      <h3>
        契約更新 <small>更新年俸 {market ? money(market.renewalSalary) : '—'}</small>
      </h3>
      <ContractActions dispatch={dispatch} playerId={id} />
      <div className="spread c-item">
        <span>市場価値 {market ? money(market.marketValue) : '—'}</span>
        <button onClick={() => dispatch({ type: 'sell_player', playerId: id })}>
          売却 {market && money(market.sellPrice)}
        </button>
      </div>
      <h3>選手成績</h3>
      <div className="table-wrap">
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
      </div>
      <h3>移籍履歴</h3>
      {p.transferHistory.map((r, i) => (
        <p key={i}>
          S{r.season} 第{r.round}節　{r.fromClubName} → {r.toClubName} ・ {money(r.fee)}
        </p>
      ))}
      {!p.transferHistory.length && <p>移籍歴はありません。</p>}
    </section>
  );
}

export function SquadView(props: CareerProps) {
  const { club, state, dispatch } = props;
  const [selected, select] = useState(club.starters[0].playerId);
  const roster = club.rosterIds.map((id) => state.players[id]);
  const starters = club.starters.map((s) => state.players[s.playerId]);
  const bench = roster.filter((p) => !starters.includes(p));
  const p = roster.find((p) => p.id === selected) ?? starters[0];
  const slotIndex = starters.indexOf(p);
  const slot = club.starters[slotIndex];
  const ace = club.tactics.aceSlotIndex === slotIndex;
  function card(player: CareerPlayer) {
    return (
      <PlayerCard
        key={player.id}
        {...props}
        p={player}
        selected={p === player}
        select={() => select(player.id)}
      />
    );
  }
  function swap(playerId: string, index: number) {
    if (dispatch({ type: 'set_starter_slot', slotIndex: index, playerId }).ok) select(playerId);
  }
  return (
    <div className="career home-grid squad">
      <div className="c-stack">
        <section className="panel">
          <h2>
            <Users />
            スターティングメンバー <small>4 vs 4</small>
          </h2>
          <div className="c-four">{starters.map(card)}</div>
          {slot ? (
            <div className="slot-editor">
              <label>
                出場選手 ・ 枠 {slotIndex + 1}
                <select value={p.id} onChange={(e) => swap(e.target.value, slotIndex)}>
                  {roster.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.player.handle} ・ {bench.includes(r) ? '控え' : '枠 ' + (starters.indexOf(r) + 1)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                キャラクター
                <select
                  value={slot.characterId}
                  onChange={(e) =>
                    dispatch({
                      type: 'set_slot_character',
                      slotIndex,
                      characterId: e.target.value as CharacterId,
                    })
                  }
                >
                  {CHARACTER_IDS.map((id) => (
                    <option key={id} value={id}>
                      {CHARACTERS[id].name} ・ M{p.player.mastery[id]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                役割
                <select
                  value={slot.role}
                  onChange={(e) =>
                    dispatch({ type: 'set_slot_role', slotIndex, role: e.target.value as TacticalRole })
                  }
                >
                  {Object.entries(roles).map(([key, name]) => (
                    <option key={key} value={key}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <button
                aria-pressed={ace}
                onClick={() =>
                  dispatch({ type: 'update_user_tactics', tactics: { aceSlotIndex: ace ? null : slotIndex } })
                }
              >
                <Star size={14} fill={ace ? 'currentColor' : 'none'} />
                {ace ? 'エース解除' : 'エース指定'}
              </button>
            </div>
          ) : (
            <div className="c-item c-row">
              {p.player.handle} を起用
              {starters.map((s, i) => (
                <button key={s.id} onClick={() => swap(p.id, i)}>
                  {i + 1} ・ {s.player.handle}と交代
                </button>
              ))}
            </div>
          )}
          <h3>
            控え選手 <small>BENCH ・ {bench.length}</small>
          </h3>
          <div className="c-four">{bench.map(card)}</div>
          {!bench.length && <p>控え選手はいません。</p>}
        </section>
        <section className="panel">
          <h2>
            <Crosshair />
            チーム戦術
          </h2>
          <TacticsEditor
            tactics={club.tactics}
            handles={starters.map((r) => r.player.handle)}
            change={(tactics) => dispatch({ type: 'update_user_tactics', tactics })}
          />
        </section>
      </div>
      <PlayerDetail {...props} p={p} />
    </div>
  );
}
