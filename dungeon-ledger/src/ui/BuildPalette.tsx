import { useLayoutEffect, useRef } from 'react';
import { Fence, LockKeyhole, MousePointer2, Pickaxe, Trash2, Users, Wrench } from './pixelIcons';
import {
  FACILITY_DEFS,
  PROVISIONAL_CONFIG as C,
  ROLE_LABELS,
  TECH_DEFS,
  TRAP_DEFS,
} from '../shared/config';
import type { FacilityType, TrapType } from '../shared/types';
import { facility, trap } from './art';
import { gold, Heading, Meter } from './common';
import type { Editor } from './DungeonCanvas';
import { coords, facilityAt, names, tileAction, tileLabel, toolInfo, type Tool } from './tools';

function Sprite({ id }: { id: TrapType | FacilityType }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const p = ref.current!.getContext('2d')!;
    p.imageSmoothingEnabled = false;
    p.clearRect(0, 0, 16, 16);
    if (id in TRAP_DEFS) trap(p, id as TrapType);
    else facility(p, id as FacilityType);
  }, [id]);
  return <canvas className="sprite" ref={ref} width={16} height={16} aria-hidden />;
}
const tools = {
  inspect: MousePointer2,
  excavate: Pickaxe,
  barricade: Fence,
  repair: Wrench,
  demolish: Trash2,
};

export function ToolHandle({ state, tool }: Pick<Editor, 'state' | 'tool'>) {
  if (tool === 'inspect') return <>建設</>;
  const Icon = tools[tool as keyof typeof tools] ?? Users;
  const sprite = tool.startsWith('trap:') || tool.startsWith('facility:');
  return (
    <>
      {sprite ? <Sprite id={tool.split(':')[1] as TrapType | FacilityType} /> : <Icon />}
      {toolInfo(state, tool).name}
    </>
  );
}

function Inspector({ state: s, selection, send, choose, tool }: Editor) {
  const t = selection && s.dungeon.tiles[selection.y]?.[selection.x];
  const f = t && facilityAt(s, t);
  const hp =
    t?.kind === 'core' ? s.coreHp : (t?.trap?.durability ?? f?.durability ?? t?.barricadeHp);
  const max =
    t?.kind === 'core'
      ? s.coreMaxHp
      : (t?.trap?.maxDurability ?? f?.maxDurability ?? t?.barricadeMaxHp);
  const stationed = s.staff.filter(
    (a) =>
      t &&
      ((a.assignment.kind === 'tile' && a.assignment.x === t.x && a.assignment.y === t.y) ||
        (a.assignment.kind === 'facility' && a.assignment.facilityId === f?.id)),
  );
  return (
    <section className="panel inspector" aria-live="polite">
      <Heading
        aside={tool !== 'inspect' && <button onClick={() => choose('inspect')}>配置を終了</button>}
      >
        <MousePointer2 />
        {t ? coords(t) + '　' + tileLabel(s, t) : '区画情報'}
      </Heading>
      {t ? (
        <>
          <div className="row">
            {hp != null && (
              <b>
                耐久 {Math.ceil(hp)} / {max}
              </b>
            )}
            {t.trap && <>発動 {t.trap.triggersTotal} 回</>}
            {f && (
              <>
                Lv.{f.level} ・ 維持 {gold(f.dailyUpkeep)}/日
              </>
            )}
            {(t.trap || f || t.kind === 'core' || t.kind === 'barricade') && (
              <button disabled={hp === max} onClick={() => send(tileAction(s, t, 'repair')!)}>
                修理
              </button>
            )}
            {(t.trap || t.kind === 'barricade' || t.kind === 'facility') && (
              <button className="negative" onClick={() => send(tileAction(s, t, 'demolish')!)}>
                撤去
              </button>
            )}
          </div>
          {hp != null && <Meter value={hp} max={max} />}
          <p>
            配置中　
            {stationed.map((a) => a.name + '（' + ROLE_LABELS[a.role] + '）').join('、') || 'なし'}
          </p>
        </>
      ) : (
        <p>地図上の区画を選択してください。</p>
      )}
      <div className="row">
        配置する人材{' '}
        {s.staff
          .filter((a) => a.role === 'defender' || a.role === 'hauler')
          .map((a) => (
            <button
              key={a.id}
              aria-pressed={tool === 'assign:' + a.id}
              onClick={() => choose(`assign:${a.id}`)}
            >
              {a.name} ・ {ROLE_LABELS[a.role]}
            </button>
          ))}
      </div>
    </section>
  );
}

export function BuildPalette(editor: Editor) {
  const { state: s, engine, tool, choose, send } = editor;
  const price = engine.getFinancialForecast().damagedTrapsRepairCost;
  const active = (a: Tool) => ({
    onClick: () => {
      choose(a === tool ? 'inspect' : a);
    },
    'aria-pressed': tool === a,
  });
  return (
    <aside className="build-panel">
      <section className="panel palette" aria-label="防衛指令">
        <div className="tools">
          {(Object.keys(tools) as (keyof typeof tools)[]).map((k) => {
            const Icon = tools[k];
            const info = toolInfo(s, k);
            return (
              <button
                key={k}
                {...active(k)}
                title={
                  info.cost
                    ? gold(info.cost) + ' ・ 維持 ' + gold(info.upkeep ?? 0) + '/日'
                    : info.name
                }
              >
                <Icon />
                {names[k]}
              </button>
            );
          })}
        </div>
        <div className="tool-help">
          掘削 {gold(C.excavateCost)}　防柵 {gold(C.barricadeCost)} ・ 維持{' '}
          {gold(C.barricadeDailyUpkeep)}/日
        </div>
        <div className="trap-grid">
          {Object.values(TRAP_DEFS).map((d) => {
            const tech =
              d.requiredTech && !s.unlockedTechs.includes(d.requiredTech)
                ? TECH_DEFS[d.requiredTech]
                : null;
            const lock = !!tech;
            return (
              <button
                className={'trap-card ' + d.type}
                key={d.type}
                {...active(`trap:${d.type}`)}
                disabled={lock}
              >
                <div className="card-title">
                  <Sprite id={d.type} />
                  <div>
                    <strong>{d.name}</strong>
                  </div>
                </div>
                <div className="prices">
                  <span>
                    建設費<b>{d.buildCost} G</b>
                  </span>
                  <span>
                    維持/日<b>{d.dailyUpkeep} G</b>
                  </span>
                  <span>
                    修理/点<b>{d.repairCostPerPoint} G</b>
                  </span>
                </div>
                <small className="specs">
                  <span>威力 {d.damage}</span>
                  <span>射程 {d.range}</span>
                  <span>間隔 {d.cooldown}秒</span>
                  {d.slowDuration && <span>減速 {d.slowDuration}秒</span>}
                  {d.burnDuration && <span>炎上 {d.burnDuration}秒</span>}
                  {d.shockDuration && <span>感電 {d.shockDuration}秒</span>}
                  {d.interceptRadius && <span>迎撃半径 {d.interceptRadius}</span>}
                </small>
                {tech && (
                  <small className="lock">
                    <LockKeyhole />要 {tech.name}
                  </small>
                )}
              </button>
            );
          })}
        </div>
        <div className="repair-row">
          <button disabled={!price} onClick={() => send({ type: 'REPAIR_ALL_TRAPS' })}>
            <Wrench />
            全罠一括修理　{gold(price)}
          </button>
          <button disabled={s.coreHp >= s.coreMaxHp} onClick={() => send({ type: 'REPAIR_CORE' })}>
            核修理 {gold(Math.ceil((s.coreMaxHp - s.coreHp) * C.coreRepairCostPerHp))}
          </button>
        </div>
        <h3>施設</h3>
        <div className="trap-grid">
          {Object.values(FACILITY_DEFS).map((d) =>
            d.type === 'core' ? null : (
              <button
                key={d.type}
                className="card-title facility-choice"
                title={d.description}
                {...active(`facility:${d.type}`)}
              >
                <Sprite id={d.type} />
                <div>
                  <strong>{d.name}</strong>
                  <small>
                    {gold(d.buildCost)} ・ 維持 {gold(d.baseUpkeep)}/日
                  </small>
                </div>
              </button>
            ),
          )}
        </div>
      </section>
      <Inspector {...editor} />
    </aside>
  );
}
