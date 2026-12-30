import { useState } from 'react';
import { Miniature } from './Miniature';
import { FacilityPanel } from './FacilityPanel';
import { UserPlus, Users } from './pixelIcons';
import {
  FACILITY_DEFS,
  GROWTH_FOCUS_DEFS,
  PROVISIONAL_CONFIG as C,
  ROLE_LABELS,
} from '../shared/config';
import type { GrowthFocus, StaffAssignment, StaffRole, StaffStats } from '../shared/types';
import { gold, Heading, Meter, ActiveSection, useRoom, type UI } from './common';
import { coords, tileLabel } from './tools';

const stats = {
  combat: '戦闘',
  craft: '製作',
  appraise: '鑑定',
  logistics: '兵站',
  commerce: '商才',
  agronomy: '農学',
};
const stages = { rookie: '新人', prime: '全盛', veteran: '熟練', retiring: '引退間近' };
function Stats({ values }: { values: StaffStats }) {
  return (
    <div className="stats">
      {(Object.keys(stats) as (keyof StaffStats)[]).map((k) => (
        <div key={k}>
          <span>{stats[k]}</span>
          <Meter value={values[k]} />
          <b>{values[k]}</b>
        </div>
      ))}
    </div>
  );
}
function assignmentKey(a: StaffAssignment) {
  if (a.kind === 'tile') return coords(a);
  if (a.kind === 'facility') return 'f-' + a.facilityId;
  return a.kind;
}
function Roster({ state: s, send, deploy }: UI & { deploy: (id: string) => void }) {
  const { focus } = useRoom();
  const member = s.staff.find((a) => a.id === focus) ?? s.staff[0];
  const places: { label: string; value: StaffAssignment }[] = [
    { label: '待機', value: { kind: 'idle' } },
    { label: '農園', value: { kind: 'farm' } },
    { label: '店舗', value: { kind: 'shop' } },
    ...s.facilities.map((f) => ({
      label: FACILITY_DEFS[f.type].name + ' ' + coords(f),
      value: { kind: 'facility' as const, facilityId: f.id },
    })),
    ...s.dungeon.tiles
      .flat()
      .filter((t) => ['floor', 'entrance', 'barricade'].includes(t.kind))
      .map((t) => ({
        label: coords(t) + '　' + tileLabel(s, t),
        value: { kind: 'tile' as const, x: t.x, y: t.y },
      })),
  ];
  return (
    <div className="stack">
      <Heading>
        <Users />
        砦の人材　{s.staff.length} 名
      </Heading>
      <div>
        {member && (
          <Dossier
            key={member.id}
            a={member}
            state={s}
            send={send}
            places={places}
            deploy={deploy}
          />
        )}
      </div>
    </div>
  );
}

function Dossier({
  a,
  state: s,
  send,
  places,
  deploy,
}: Pick<UI, 'state' | 'send'> & {
  a: UI['state']['staff'][number];
  places: { label: string; value: StaffAssignment }[];
  deploy: (id: string) => void;
}) {
  const staffId = a.id;
  return (
    <article className="panel pad" key={staffId}>
      <Heading
        aside={<small>{a.isFamily ? '一家 ・ 0 G' : '雇用 ・ 日給 ' + gold(a.dailyWage)}</small>}
      >
        {a.name} <small>{a.title}</small>
      </Heading>
      <p>
        適性 {ROLE_LABELS[a.aptitude]}　士気 {a.morale}　{stages[a.careerStage]} ・{' '}
        {a.isFamily ? '引退なし' : '残り ' + Math.max(0, a.careerMaxDays - a.ageDays) + ' 日'}
      </p>
      <div className="line">
        <b>Lv.{a.level}</b>
        <small>
          XP　{a.xp} / {a.xpToNext}
        </small>
      </div>
      <Meter value={a.xp} max={a.xpToNext} color="var(--mint)" />
      <Stats values={a.stats} />
      <label>
        役割
        <select
          value={a.role}
          onChange={(e) =>
            send({ type: 'SET_STAFF_ROLE', staffId, role: e.target.value as StaffRole })
          }
        >
          {Object.entries(ROLE_LABELS).map(([k, v]) => (
            <option value={k} key={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label>
        成長方針
        <select
          value={a.growthFocus}
          onChange={(e) =>
            send({
              type: 'SET_STAFF_GROWTH_FOCUS',
              staffId,
              focus: e.target.value as GrowthFocus,
            })
          }
        >
          {Object.values(GROWTH_FOCUS_DEFS).map((d) => (
            <option value={d.id} key={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </label>
      <p>{GROWTH_FOCUS_DEFS[a.growthFocus].description}</p>
      <label>
        配置先
        <select
          value={assignmentKey(a.assignment)}
          onChange={(e) => {
            const place = places.find((v) => assignmentKey(v.value) === e.target.value);
            if (place) send({ type: 'ASSIGN_STAFF', staffId, assignment: place.value });
          }}
        >
          {places.map((p) => (
            <option key={assignmentKey(p.value)} value={assignmentKey(p.value)}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      {(['weapon', 'armor'] as const).map((slot) => {
        const id = slot === 'weapon' ? a.equippedWeaponId : a.equippedArmorId;
        return (
          <div key={slot} className="line entry">
            {slot === 'weapon' ? '武器' : '防具'}　
            {s.inventory.find((i) => i.id === id)?.name ?? '未装備'}
            {id && (
              <button onClick={() => send({ type: 'UNEQUIP_ITEM', staffId, slot })}>外す</button>
            )}
          </div>
        );
      })}
      <div className="row actions">
        <button onClick={() => deploy(a.id)}>地図に配置</button>
        <button onClick={() => send({ type: 'TRAIN_STAFF', staffId })}>
          訓練 {gold(C.trainStaffCost)}
        </button>
        {!a.isFamily && (
          <button className="negative" onClick={() => send({ type: 'DISMISS_STAFF', staffId })}>
            解雇
          </button>
        )}
      </div>
    </article>
  );
}
function Candidates({ state: s, send }: UI) {
  const [selected, choose] = useState('');
  const a = s.candidates.find((person) => person.id === selected) ?? s.candidates[0];
  return (
    <div className="stack">
      <Heading
        aside={
          <button onClick={() => send({ type: 'REFRESH_CANDIDATES' })}>
            候補を更新 {gold(C.candidateRefreshCost)}
          </button>
        }
      >
        <UserPlus />
        雇用候補
      </Heading>
      <div className="roster">
        {s.candidates.map((c) => (
          <button key={c.id} title={c.name} aria-pressed={a === c} onClick={() => choose(c.id)}>
            <Miniature role={c.aptitude} />
            <span>{c.name}</span>
            <small>{ROLE_LABELS[c.aptitude]}</small>
          </button>
        ))}
      </div>
      {a ? (
        <article className="panel pad" key={a.id}>
          <h3>
            {a.name}　{a.title}
          </h3>
          <p>
            適性 {ROLE_LABELS[a.aptitude]}　日給 {gold(a.dailyWage)}　現役 {a.careerMaxDays} 日
          </p>
          <Stats values={a.stats} />
          <button
            className="accent"
            onClick={() => send({ type: 'HIRE_STAFF', candidateId: a.id })}
          >
            雇用 {gold(a.hireCost)}
          </button>
        </article>
      ) : (
        <p>候補を更新してください。</p>
      )}
    </div>
  );
}

export function StaffPanel(props: UI & { deploy: (id: string) => void }) {
  return (
    <ActiveSection
      pages={{
        在籍人材: <Roster {...props} />,
        雇入れ: <Candidates {...props} />,
        '施設・研究': <FacilityPanel {...props} />,
      }}
    />
  );
}
