import { useState } from 'react';
import { Crosshair, Gauge, Play, Users } from 'lucide-react';
import { PRESET_PLAYERS, SHOWCASE_SCENARIOS } from '../shared/presets';
import { CHARACTER_IDS, CHARACTERS } from '../shared/characters';
import type {
  EffectiveProfile,
  LineupSlot,
  MatchConfig,
  TacticalRole,
  TeamSetup,
  TeamSide,
} from '../shared/types';
import {
  Crest,
  fixed,
  LabHeader,
  type LabProps,
  Portrait,
  sides,
  Slider,
  TacticsEditor,
  teamKey,
  WatchButton,
} from './common';

const attributes = [
  ['reaction', '反応速度'],
  ['mechanics', '操作精度'],
  ['decision', '判断力'],
  ['tactics', '戦術理解'],
  ['teamwork', 'チーム連携'],
  ['mental', 'メンタル'],
] as const;
const roles = {
  auto: '自動',
  striker: 'ストライカー',
  playmaker: '司令塔',
  enforcer: 'ブレイカー',
  sweeper: '守護役',
};
export function Profile({ p }: { p: EffectiveProfile }) {
  return (
    <div className="profile">
      <h3>
        <Gauge size={17} />
        実効プロフィール <small>MASTERY {p.characterMastery}</small>
      </h3>
      <div className="ovr">
        {[
          ['基礎 OVR', fixed(p.baseOvr)],
          ['熟練度補正', (p.specialistBonus >= 0 ? '+' : '') + fixed(p.specialistBonus)],
          ['実効 OVR', fixed(p.effectiveOvr)],
        ].map(([l, v], i) => (
          <span key={l}>
            {l}
            <strong className={i === 1 ? (p.specialistBonus >= 0 ? 'up' : 'down') : ''}>{v}</strong>
          </span>
        ))}
      </div>
      <div className="efficiency">
        {[
          ['実効反応', fixed(p.effectiveReaction)],
          ['実効操作', fixed(p.effectiveMechanics)],
          ['実効判断', fixed(p.effectiveDecision)],
          ['操作効率', fixed(p.pilotEfficiency * 100) + '%'],
          ['スキル効率', fixed(p.skillEfficiency * 100) + '%'],
          ['判断周期', p.reactionIntervalTicks + ' ticks'],
        ].map(([l, v]) => (
          <span key={l}>
            {l}
            <b>{v}</b>
          </span>
        ))}
      </div>
    </div>
  );
}
function TeamEditor({
  side,
  draft,
  engine,
  edit,
}: { side: TeamSide } & Pick<LabProps, 'draft' | 'engine' | 'edit'>) {
  const [index, select] = useState(0);
  const key = teamKey(side),
    team = draft[key];
  const slot = team.lineup[Math.min(index, team.lineup.length - 1)],
    { player, characterId } = slot;
  function update(fn: (team: TeamSetup) => void) {
    edit((c) => fn(c[key]));
  }
  function updateSlot(fn: (slot: LineupSlot) => void) {
    update((t) => fn(t.lineup[Math.min(index, t.lineup.length - 1)]));
  }
  return (
    <section className={'panel team-editor ' + side} aria-label={'チーム' + side}>
      <h2>
        <Crest side={side} />
        TEAM {side} <span>{team.name}</span>
      </h2>
      <div className="pair names">
        <label>
          チーム名
          <input
            maxLength={22}
            value={team.name}
            onChange={(e) => {
              const v = e.target.value;
              update((t) => {
                t.name = v;
              });
            }}
          />
        </label>
        <label>
          略称
          <input
            maxLength={5}
            value={team.shortName}
            onChange={(e) => {
              const v = e.target.value;
              update((t) => {
                t.shortName = v;
              });
            }}
          />
        </label>
      </div>
      <h3>
        <Users />
        出場選手
      </h3>
      <div className="slots">
        {team.lineup.map((item, i) => (
          <button key={i} aria-pressed={slot === item} onClick={() => select(i)}>
            <Portrait side={side} id={item.characterId} size={40} />
            <span>
              {team.tactics.aceSlotIndex === i ? '★ ' : ''}
              {item.player.handle}
            </span>
            <small>{CHARACTERS[item.characterId].name}</small>
          </button>
        ))}
      </div>
      <label>
        選手
        <select
          value={player.id}
          onChange={(e) => {
            const picked = PRESET_PLAYERS.find((v) => v.id === e.target.value)!;
            updateSlot((item) => {
              item.player = structuredClone(picked);
            });
          }}
        >
          {PRESET_PLAYERS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.handle} ／ {p.name} ・ {p.tag}
            </option>
          ))}
        </select>
      </label>
      <div className="pair">
        <label>
          キャラクター
          <select
            value={characterId}
            onChange={(e) => {
              const v = e.target.value as LineupSlot['characterId'];
              updateSlot((item) => {
                item.characterId = v;
              });
            }}
          >
            {CHARACTER_IDS.map((id) => (
              <option key={id} value={id}>
                {CHARACTERS[id].name} ・ 熟練 {player.mastery[id]}
              </option>
            ))}
          </select>
        </label>
        <label>
          役割
          <select
            value={slot.role}
            onChange={(e) => {
              const v = e.target.value as TacticalRole;
              updateSlot((item) => {
                item.role = v;
              });
            }}
          >
            {Object.entries(roles).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="attributes">
        {attributes.map(([attr, name]) => (
          <Slider
            name={name}
            key={attr}
            min={1}
            value={player[attr]}
            onChange={(v) =>
              updateSlot((item) => {
                item.player[attr] = v;
              })
            }
          />
        ))}
      </div>
      <Slider
        name={CHARACTERS[characterId].name + 'の熟練度'}
        value={player.mastery[characterId]}
        onChange={(v) =>
          updateSlot((item) => {
            item.player.mastery[characterId] = v;
          })
        }
      />
      <Profile p={engine.evaluatePlayerForCharacter(player, characterId, draft.patch)} />
      <details>
        <summary>工程6 プレビュー ・ 年齢と潜在能力</summary>
        <p>{player.bio}</p>
        <Slider
          name="年齢"
          min={15}
          max={50}
          unit="歳"
          value={player.age}
          onChange={(v) =>
            updateSlot((item) => {
              item.player.age = v;
            })
          }
        />
        <Slider
          name="潜在能力"
          value={player.potential}
          onChange={(v) =>
            updateSlot((item) => {
              item.player.potential = v;
            })
          }
        />
      </details>
      <h3>
        <Crosshair />
        チーム戦術
      </h3>
      <TacticsEditor
        characters={team.lineup.map((v) => v.characterId)}
        tactics={team.tactics}
        handles={team.lineup.map((v) => v.player.handle)}
        change={(v) =>
          update((t) => {
            t.tactics = v;
          })
        }
      />
    </section>
  );
}

export function TeamLabView({
  draft,
  engine,
  watch,
  edit,
  load,
}: LabProps & { load: (config: MatchConfig) => void }) {
  const action = <WatchButton onClick={() => watch(draft)} />;
  return (
    <>
      <LabHeader title="編成・選手・戦術ラボ" subtitle="TEAM LAB" action={action} />
      <h2>
        ショーケース <small>設定を選んで編成とルールを読み込み</small>
      </h2>
      <div className="scenarios">
        {SHOWCASE_SCENARIOS.map((v) => (
          <section className="panel" key={v.id}>
            <button
              className="scenario"
              aria-pressed={JSON.stringify(draft) === JSON.stringify(v.config)}
              onClick={() => load(v.config)}
            >
              <small>{v.badge}</small>
              <strong>{v.title}</strong>
              <p>{v.description}</p>
            </button>
            <button className="instant" onClick={() => watch(v.config, v.id)}>
              <Play size={13} />
              すぐに観戦
            </button>
          </section>
        ))}
      </div>
      <div className="dual">
        {sides.map((side) => (
          <TeamEditor key={side} {...{ side, draft, engine, edit }} />
        ))}
      </div>
      <div className="end-action">{action}</div>
    </>
  );
}
