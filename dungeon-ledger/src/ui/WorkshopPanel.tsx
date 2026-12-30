import { useState } from 'react';
import { Anvil, Package, Search, LockKeyhole, UserRound } from './pixelIcons';
import { Miniature } from './Miniature';
import { CATEGORY_LABELS, PROVISIONAL_CONFIG as C } from '../shared/config';
import type { ItemInstance } from '../shared/types';
import { gold, Heading, materials, Meter, rarity, ActiveSection, type UI } from './common';

const jobs = { repair: '修復', refine: '加工', research: '研究消費' };
function Item({ item: i, engine, state: s, send }: UI & { item: ItemInstance }) {
  const [user, equip] = useState('');
  const v = engine.getItemValuation(i.id);
  const lock = i.lockedByJobId
    ? '作業中'
    : i.listedInShopId
      ? '出品中'
      : i.equippedByStaffId
        ? '装備中 ・ ' + s.staff.find((a) => a.id === i.equippedByStaffId)?.name
        : '';
  const itemId = i.id,
    category = i.category;
  const workable = ['weapon', 'armor', 'relic'].includes(category);
  return (
    <article className="panel pad">
      <Heading aside={<small>レア度　{rarity[i.rarity]}</small>}>
        {i.name} {i.upgradeStage > 0 && '+' + i.upgradeStage}
      </Heading>
      <div className="balance">
        <div>
          分類 <b>{CATEGORY_LABELS[category]}</b>
        </div>
        <div>
          品質 <b>{i.quality}</b>
        </div>
        <div>
          状態 <b>{i.condition}</b>
        </div>
        <div>
          潜在 <b>{i.appraised ? i.potential : '?'}</b>
        </div>
      </div>
      <div className="line">
        累計投資額 <span>{gold(i.investedCost)}</span>
      </div>
      {v && (
        <div className="line">
          現在の相場見積り <b>{gold(v.normalPrice)}</b>
        </div>
      )}
      {lock ? (
        <b>{lock}</b>
      ) : (
        <>
          {v && workable && (
            <div className="entry">
              {(['repair', 'refine'] as const).map((kind) => {
                const repair = kind === 'repair';
                return (
                  <div className="line job-cost" key={kind}>
                    <button
                      disabled={repair ? i.condition >= 95 : i.upgradeStage >= 3}
                      onClick={() => send({ type: 'START_WORKSHOP_JOB', kind, itemId })}
                    >
                      {jobs[kind]}費　{gold(repair ? v.repairCost : v.refineCost)}
                    </button>
                    <small>
                      必要資材　
                      {materials(repair ? v.repairMaterials : v.refineMaterials) || 'なし'}
                    </small>
                  </div>
                );
              })}
            </div>
          )}
          <div className="row actions">
            <button disabled={i.appraised} onClick={() => send({ type: 'APPRAISE_ITEM', itemId })}>
              {i.appraised ? '鑑定済' : '鑑定 ' + gold(C.appraiseCost)}
            </button>
            {(workable || category === 'remains') && (
              <button
                onClick={() => send({ type: 'START_WORKSHOP_JOB', kind: 'research', itemId })}
              >
                研究消費 10 G
              </button>
            )}
            <button onClick={() => send({ type: 'DISMANTLE_ITEM', itemId })}>分解</button>
          </div>
          {(category === 'weapon' || category === 'armor') && (
            <div className="row actions">
              <select
                aria-label="装備する人材"
                value={user}
                onChange={(e) => equip(e.target.value)}
              >
                <option value="">人材を選択</option>
                {s.staff.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                    {(category === 'weapon' ? a.equippedWeaponId : a.equippedArmorId)
                      ? '（交換）'
                      : ''}
                  </option>
                ))}
              </select>
              <button
                disabled={!user}
                onClick={() => send({ type: 'EQUIP_ITEM', itemId, staffId: user, slot: category })}
              >
                装備
              </button>
            </div>
          )}
        </>
      )}
    </article>
  );
}

export function WorkshopPanel(ui: UI) {
  const { state: s } = ui;
  const [category, filter] = useState(''),
    [query, search] = useState('');
  const [focus, selectItem] = useState('');
  const cap =
    s.facilities
      .filter((f) => f.type === 'warehouse')
      .reduce((n, f) => n + f.productionCapacity, 0) || 10;
  const used = s.inventory.filter((i) => !i.equippedByStaffId && !i.listedInShopId).length;
  const items = s.inventory.filter(
    (i) => (!category || category === i.category) && i.name.includes(query.trim()),
  );
  const selected = items.find((i) => i.id === focus) ?? items[0];
  return (
    <ActiveSection
      pages={{
        戦利品蔵: (
          <div className="stack">
            <section className="panel pad">
              <Heading
                aside={
                  <b>
                    {used} / {cap}
                  </b>
                }
              >
                <Package />
                戦利品倉庫
              </Heading>
              <Meter value={used} max={cap} />
              <div className="row actions">
                <select
                  aria-label="分類で絞り込み"
                  value={category}
                  onChange={(e) => filter(e.target.value)}
                >
                  <option value="">全分類</option>
                  {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                    <option value={k} key={k}>
                      {v}
                    </option>
                  ))}
                </select>
                <label className="search">
                  <Search />
                  <input
                    placeholder="品名で検索"
                    value={query}
                    onChange={(e) => search(e.target.value)}
                  />
                </label>
              </div>
            </section>
            {!items.length && (
              <div className="panel pad">
                {s.inventory.length ? '一致する品はありません。' : '蔵は空です。'}
              </div>
            )}
            <div className="slots">
              {items.map((i) => (
                <button
                  key={i.id}
                  className={'slot ' + i.rarity}
                  aria-pressed={selected === i}
                  title={i.name + ' ・ ' + rarity[i.rarity] + ' ・ 状態 ' + i.condition}
                  aria-label={i.name}
                  onClick={() => selectItem(i.id)}
                >
                  <Miniature category={i.category} />
                  {i.equippedByStaffId ? (
                    <UserRound />
                  ) : (
                    (i.lockedByJobId || i.listedInShopId) && <LockKeyhole />
                  )}
                  <Meter value={i.condition} color="var(--mint)" />
                </button>
              ))}
              {Array.from({ length: Math.max(0, 8 - items.length) }, (_, i) => (
                <span key={i} className="slot" />
              ))}
            </div>
            {selected && <Item key={selected.id} item={selected} {...ui} />}
          </div>
        ),
        作業台: (
          <section className="panel pad">
            <Heading>
              <Anvil />
              作業記録
            </Heading>
            {!s.workshopJobs.length && <p>進行中の作業はありません。</p>}
            {s.workshopJobs.map((j) => (
              <div className="entry" key={j.id}>
                <div className="line">
                  <b>
                    {jobs[j.kind]}　{s.inventory.find((i) => i.id === j.itemId)?.name}
                  </b>
                  残り {j.daysRemaining} 日
                </div>
                <Meter value={j.totalDays - j.daysRemaining} max={j.totalDays} />
                <small>
                  {s.staff.find((a) => a.id === j.assignedStaffId)?.name}　{gold(j.upfrontCost)}
                  {materials(j.materialCost) && ' ・ ' + materials(j.materialCost)}
                </small>
              </div>
            ))}
          </section>
        ),
      }}
    />
  );
}
