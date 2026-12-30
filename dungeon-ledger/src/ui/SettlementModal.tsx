import type { ReactNode } from 'react';
import { BookOpen, ShieldAlert, Swords } from './pixelIcons';
import { PROVISIONAL_CONFIG as C } from '../shared/config';
import { Dialog, gold, Heading, materials, signed, tone, type UI } from './common';

function Breakdown({
  data,
  labels,
}: {
  data: Record<string, number>;
  labels: Record<string, string>;
}) {
  return (
    <>
      {Object.entries(labels).map(([k, name], index) => (
        <div className="line" key={k} style={{ animationDelay: index * 36 + 'ms' }}>
          <span>{name}</span>
          {gold(data[k])}
        </div>
      ))}
    </>
  );
}
export function SettlementModal({
  state: s,
  engine,
  send,
  menu,
  message,
  tutorial,
}: UI & {
  menu: () => void;
  message: ReactNode;
  tutorial?: ReactNode;
}) {
  const d = s.lastSettlement,
    b = d?.battleSummary;
  if (s.phase !== 'settlement' || !d) {
    const collapse = s.phase === 'collapsed',
      title = collapse ? '防衛崩壊' : '破産';
    return (
      <Dialog label={title}>
        <Heading>
          <ShieldAlert />
          {title}
        </Heading>
        <p>
          {collapse
            ? '蒼脈核が損壊しました。緊急再建費 ' +
              gold(C.emergencyRebuildCost) +
              ' で続行できます。'
            : '債務の限度を超え、砦の経営を継続できません。'}
        </p>
        <div className="row">
          {collapse && (
            <button className="primary" onClick={() => send({ type: 'EMERGENCY_REBUILD' })}>
              緊急再建して続行
            </button>
          )}
          <button onClick={menu}>≡ メニュー</button>
        </div>
        {message}
      </Dialog>
    );
  }
  const cost = engine.getFinancialForecast().damagedTrapsRepairCost;
  return (
    <Dialog label="日次決算">
      <div data-testid="settlement-modal" className="settlement">
        <Heading
          aside={<b className={'wax ' + tone(d.netProfit)}>純損益　{signed(d.netProfit)}</b>}
        >
          <BookOpen />第 {d.day} 日 ・ 日次決算
        </Heading>
        {tutorial}
        <div className="cashflow">
          <span>
            開始現金 <b>{gold(d.cashBefore)}</b>
          </span>
          →
          <span>
            終了現金 <b>{gold(d.cashAfter)}</b>
          </span>
        </div>
        <div className="columns">
          <div>
            <h3 className="positive">収入　{gold(d.revenue.total)}</h3>
            <Breakdown
              data={d.revenue}
              labels={{
                lootCash: '戦利金',
                marketSales: '市場売却',
                blackMarketSales: '闇市売却',
                farmSales: '農園売上',
                shopSales: '店舗売上',
              }}
            />
          </div>
          <div>
            <h3 className="negative">支出　{gold(d.expenses.total)}</h3>
            <Breakdown
              data={d.expenses}
              labels={{
                facilityUpkeep: '施設維持',
                trapUpkeep: '罠・防柵維持',
                staffWages: '人件費',
                repairs: '修理費',
                investments: '投資',
                sideBusinessUpkeep: '副業費用',
                debtInterest: '債務利子',
              }}
            />
          </div>
        </div>
        <p className="note">
          在庫 {gold(d.inventoryAssetValue)}　施設 {gold(d.facilityAssetValue)}　総資産{' '}
          {gold(d.totalNetWorth)}
        </p>
        {b ? (
          <>
            <Heading>
              <Swords />
              {b.raidName}
            </Heading>
            <p>
              撃破 {b.defeated} / {b.totalEnemies}　核損害 {b.coreDamage}　罠発動 {b.trapsTriggered}{' '}
              回　砲撃阻止 {b.bombardmentsBlocked} ／ 着弾 {b.bombardmentsHit}
            </p>
            <p>
              回収品　{b.recoveredItems.map((i) => i.name).join('、') || 'なし'}
              <br />
              回収資材　{materials(b.recoveredMaterials) || 'なし'}
            </p>
          </>
        ) : (
          <p>静穏日 ・ 侵攻なし</p>
        )}
        {d.highlights.length > 0 && (
          <>
            <h3>本日の出来事</h3>
            <ul>
              {d.highlights.map((h, i) => (
                <li key={i}>{h}</li>
              ))}
            </ul>
          </>
        )}
        <div className="dialog-actions">
          <button onClick={() => send({ type: 'FINISH_SETTLEMENT', repairAllTraps: true })}>
            罠を一括修理して翌日へ　{gold(cost)}
          </button>
          <button
            className="primary"
            data-testid="finish-settlement-btn"
            onClick={() => send({ type: 'FINISH_SETTLEMENT' })}
          >
            このまま翌日へ
          </button>
        </div>
        {message}
      </div>
    </Dialog>
  );
}
