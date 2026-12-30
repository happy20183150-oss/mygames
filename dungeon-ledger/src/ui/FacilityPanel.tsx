import { useState } from 'react';
import { Castle, FlaskConical } from './pixelIcons';
import { FACILITY_DEFS, TECH_DEFS } from '../shared/config';
import { gold, Heading, Meter, percent, type UI } from './common';
import { coords } from './tools';

export function FacilityPanel({ state: s, send }: UI) {
  const [facility, inspect] = useState('');
  const [tech, study] = useState('');
  const current = s.facilities.find((f) => f.id === facility) ?? s.facilities[0];
  const techs = Object.values(TECH_DEFS);
  const selected = techs.find((d) => d.id === tech) ?? techs[0];
  return (
    <div className="stack">
      <Heading aside={<b>{s.researchPoints} RP</b>}>
        <Castle />
        稼働施設
      </Heading>
      <div className="research-strip">
        {s.facilities.map((f) => (
          <button key={f.id} aria-pressed={f === current} onClick={() => inspect(f.id)}>
            {FACILITY_DEFS[f.type].name} <small>{coords(f)}</small>
          </button>
        ))}
      </div>
      <div>{current && <Facility key={current.id} f={current} state={s} send={send} />}</div>
      <Heading aside={<b>保有 {s.researchPoints} RP</b>}>
        <FlaskConical />
        技術系統図
      </Heading>
      <div className="research-strip">
        {techs.map((d) => (
          <button key={d.id} aria-pressed={d === selected} onClick={() => study(d.id)}>
            {d.name}
            <small>{s.unlockedTechs.includes(d.id) ? '解禁済' : d.rpCost + ' RP'}</small>
          </button>
        ))}
      </div>
      <div>
        <Research key={selected.id} d={selected} state={s} send={send} />
      </div>
    </div>
  );
}

function Facility({
  f,
  state: s,
  send,
}: Pick<UI, 'state' | 'send'> & { f: UI['state']['facilities'][number] }) {
  const d = FACILITY_DEFS[f.type],
    core = f.type === 'core',
    hp = core ? s.coreHp : f.durability,
    max = core ? s.coreMaxHp : f.maxDurability;
  return (
    <article className="panel pad" key={f.id}>
      <Heading
        aside={
          <small>
            {coords(f)} ・ Lv.{f.level} / {f.maxLevel}
          </small>
        }
      >
        {d.name}
      </Heading>
      <p>{d.description}</p>
      <div className="line">
        耐久 {Math.ceil(hp)} / {max}
        <b>維持 {gold(f.dailyUpkeep)}/日</b>
      </div>
      <Meter value={hp} max={max} color={d.color} />
      <p>
        処理能力 {f.productionCapacity}　効率 {percent(f.efficiency)}
      </p>
      <div className="row">
        <button
          className="accent"
          disabled={f.level >= f.maxLevel}
          onClick={() => send({ type: 'UPGRADE_FACILITY', facilityId: f.id })}
        >
          {f.level >= f.maxLevel ? '最高レベル' : '増強 ' + gold(d.upgradeBaseCost * f.level)}
        </button>
        <button
          disabled={hp >= max}
          onClick={() =>
            send(core ? { type: 'REPAIR_CORE' } : { type: 'REPAIR_FACILITY', facilityId: f.id })
          }
        >
          修理
        </button>
      </div>
    </article>
  );
}

function Research({
  d,
  state: s,
  send,
}: Pick<UI, 'state' | 'send'> & { d: (typeof TECH_DEFS)[keyof typeof TECH_DEFS] }) {
  const unlocked = s.unlockedTechs.includes(d.id),
    req = d.prerequisite,
    ready = !req || s.unlockedTechs.includes(req);
  return (
    <article key={d.id} className="panel pad">
      <Heading>{d.name}</Heading>
      <p className={ready ? 'positive' : 'gold-text'}>
        {req
          ? (ready ? '履修済' : '要研究') + '　' + TECH_DEFS[req].name + ' → ' + d.name
          : '基礎研究 ・ 前提なし'}
      </p>
      <p>
        {d.id === 'shock_engineering'
          ? '「雷紋コイル」解禁'
          : d.id === 'aegis_shielding'
            ? '「対砲撃遮蔽ノード」解禁'
            : d.description}
      </p>
      <div className="line">
        <b>
          {d.rpCost} RP ・ {gold(d.cashCost)}
        </b>
        <button
          className="accent"
          disabled={unlocked || !ready}
          onClick={() => send({ type: 'UNLOCK_TECH', techId: d.id })}
        >
          {unlocked ? '解禁済' : '研究を解禁'}
        </button>
      </div>
    </article>
  );
}
