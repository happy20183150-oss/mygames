import { useEffect, useRef, useState } from 'react';
import { BookOpen, Coins, Flag, Trash2 } from './pixelIcons';
import type { DailyLedgerRecord, FinancialForecast, GoalMetric } from '../shared/types';
import { PROVISIONAL_CONFIG as C } from '../shared/config';
import { gold, Heading, Meter, num, signed, tone, ActiveSection, type UI } from './common';

const metrics: Record<GoalMetric, string> = {
  cash: '手元現金',
  net_worth: '総資産',
  day: '日数',
  workshop_level: '工房レベル',
  masterwork_sold: '名品売却数',
  defeated_enemies: '累計撃破数',
};

function Chart({ rows }: { rows: DailyLedgerRecord[] }) {
  const days = rows.slice(-30);
  if (!days.length) return <p>決算の記録はありません。</p>;
  const values = days.flatMap((d) => [d.cashAfter, d.totalNetWorth, d.netProfit]);
  const lo = Math.min(0, ...values),
    hi = Math.max(1, ...values);
  const y = (v: number) => 180 - (154 * (v - lo)) / (hi - lo),
    x = (i: number) => 88 + (500 * (i + 0.5)) / days.length;
  return (
    <>
      <div className="row legend">
        <span className="gold-text">━ 現金</span>
        <span className="sky">━ 総資産</span>
        <span>
          ▮ 純損益（<span className="positive">＋</span> / <span className="negative">−</span>）
        </span>
      </div>
      <svg
        className="ledger-chart"
        viewBox="0 0 610 212"
        role="img"
        aria-label="現金、総資産、純損益の推移"
      >
        {[hi, (hi + lo) / 2, lo].map((v, i) => (
          <g key={i}>
            <path d={'M88 ' + y(v) + 'h500'} stroke="#3d4550" strokeDasharray="3 3" />
            <text textAnchor="end" x={79} y={y(v) + 4}>
              {gold(Math.round(v))}
            </text>
          </g>
        ))}
        <path d={'M88 ' + y(0) + 'h500'} stroke="#899092" />
        {days.map((d, i) => {
          const w = Math.min(30, 320 / days.length);
          return (
            <g key={d.day}>
              <title>
                第{d.day}日 ・ 現金 {gold(d.cashAfter)} ／ 総資産 {gold(d.totalNetWorth)} ／ 純損益{' '}
                {signed(d.netProfit)}
              </title>
              <rect
                x={x(i) - w / 2}
                y={Math.min(y(0), y(d.netProfit))}
                width={w}
                height={Math.abs(y(0) - y(d.netProfit))}
                fill={d.netProfit < 0 ? 'var(--red)' : 'var(--mint)'}
              />
              {i % Math.ceil(days.length / 7) === 0 && (
                <text x={x(i)} y={203} textAnchor="middle">
                  {d.day}日
                </text>
              )}
            </g>
          );
        })}
        {(['cashAfter', 'totalNetWorth'] as const).map((key) => (
          <g key={key} fill={key === 'cashAfter' ? 'var(--gold)' : 'var(--sky)'}>
            <polyline
              fill="none"
              stroke={key === 'cashAfter' ? 'var(--gold)' : 'var(--sky)'}
              strokeWidth={2.5}
              points={days.map((d, i) => [x(i), y(d[key])]).join(' ')}
            />
            {days.map((d, i) => (
              <rect key={d.day} x={x(i) - 3} y={y(d[key]) - 3} width={6} height={6} />
            ))}
          </g>
        ))}
      </svg>
    </>
  );
}
function RollingGold({ cash, previous }: { cash: number; previous: number }) {
  const [value, setValue] = useState(previous);
  const displayed = useRef(previous);
  useEffect(() => {
    const from = displayed.current;
    const start = performance.now();
    let frame = 0;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const tick = (now: number) => {
      const f = reduced ? 1 : Math.min(1, Math.max(0, (now - start) / 540));
      displayed.current = f === 1 ? cash : Math.round(cash + (from - cash) * (1 - f) ** 3);
      setValue(displayed.current);
      if (f < 1) frame = requestAnimationFrame(tick);
    };
    tick(start);
    return () => cancelAnimationFrame(frame);
  }, [cash]);
  return (
    <b className={cash < 0 ? 'negative' : ''} data-testid="hud-cash" aria-label={gold(cash)}>
      {gold(value)}
    </b>
  );
}
function Treasury({
  forecast: f,
  debtDays,
  previous,
}: {
  previous: number;
  forecast: FinancialForecast;
  debtDays: number;
}) {
  const bills = [
    ['施設', f.facilityUpkeep],
    ['罠・防柵', f.trapUpkeep],
    ['人件費', f.staffWages],
    ['副業', f.sideBusinessUpkeep],
    ['利子', f.debtInterest],
  ] as const;
  return (
    <div className="columns treasury">
      <div className="stack">
        <section className="panel pad reserves">
          <Heading aside={f.cash < 0 && <strong className="negative">債務中　{debtDays}日</strong>}>
            <Coins />
            金庫の現在高 <small>手元現金</small>
          </Heading>
          <RollingGold cash={f.cash} previous={previous} />
          <div className="line entry">
            <span>固定費差引後の見込み</span>
            <b className={f.projectedCashAfterFixed < 0 ? 'negative' : ''}>
              {gold(f.projectedCashAfterFixed)}
            </b>
          </div>
          {f.liquidityWarning && (
            <p className="negative">
              資金繰り警告　
              {f.cash < 0
                ? '債務日利 ' + C.debtInterestRate * 100 + '%'
                : '手元の資金が少なくなっています。'}
            </p>
          )}
        </section>
        <section className="panel pad">
          <Heading>資産評価額</Heading>
          <div className="line">
            在庫 <b>{gold(f.estimatedInventoryValue)}</b>
          </div>
          <div className="line">
            施設・罠 <b>{gold(f.estimatedFacilityValue)}</b>
          </div>
        </section>
      </div>
      <section className="panel pad">
        <Heading aside={<b>{gold(f.totalFixedExpenses)} / 日</b>}>固定維持費の見込み</Heading>
        {bills.map(([label, amount]) => (
          <div className="line entry" key={label}>
            {label} <span>{gold(amount)}</span>
          </div>
        ))}
        <div className="line entry repair-estimate">
          罠の修理見積り <b>{gold(f.damagedTrapsRepairCost)}</b>
        </div>
      </section>
    </div>
  );
}

export function VaultPanel({
  state: s,
  send,
  forecast,
  previous,
}: UI & { forecast: FinancialForecast; previous: number }) {
  const [metric, setMetric] = useState<GoalMetric>('cash'),
    [title, setTitle] = useState(''),
    [target, setTarget] = useState('1000');
  return (
    <ActiveSection
      pages={{
        '金庫・見込み': <Treasury previous={previous} forecast={forecast} debtDays={s.debtDays} />,
        日次帳簿: (
          <div className="stack">
            <section className="panel pad">
              <Heading aside={<small>直近30日まで</small>}>
                <BookOpen />
                資産と利益
              </Heading>
              <Chart rows={s.ledger} />
            </section>
            <section className="panel pad">
              <Heading>日次帳簿</Heading>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      {['日', '開始現金', '収入', '支出', '純損益', '終了現金', '総資産'].map(
                        (h) => (
                          <th key={h}>{h}</th>
                        ),
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {[...s.ledger].reverse().map((d) => (
                      <tr key={d.day}>
                        <td>{d.day}</td>
                        <td>{gold(d.cashBefore)}</td>
                        <td>{gold(d.revenue.total)}</td>
                        <td>{gold(d.expenses.total)}</td>
                        <td className={tone(d.netProfit)}>{signed(d.netProfit)}</td>
                        <td>{gold(d.cashAfter)}</td>
                        <td>{gold(d.totalNetWorth)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        ),
        目標: (
          <div className="columns">
            <section className="panel pad">
              <Heading>
                <Flag />
                自由目標
              </Heading>
              {s.goals.map((g) => (
                <div className="entry" key={g.id}>
                  <div className="line">
                    <b>
                      {g.completed ? '達成 ・ ' : ''}
                      {g.title}
                    </b>
                    <button
                      aria-label={g.title + 'を削除'}
                      onClick={() => send({ type: 'REMOVE_GOAL', goalId: g.id })}
                    >
                      <Trash2 />
                    </button>
                  </div>
                  <small>
                    {metrics[g.metric]}　{num(g.currentValue)} / {num(g.targetValue)}
                  </small>
                  <Meter
                    value={g.currentValue}
                    max={g.targetValue}
                    color={g.completed ? 'var(--mint)' : undefined}
                  />
                </div>
              ))}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (
                    send({
                      type: 'ADD_GOAL',
                      title: title.trim(),
                      metric,
                      targetValue: Number(target),
                    }).ok
                  )
                    setTitle('');
                }}
              >
                <label>
                  目標名
                  <input
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="例　運転資金を確保"
                  />
                </label>
                <label>
                  達成条件
                  <select value={metric} onChange={(e) => setMetric(e.target.value as GoalMetric)}>
                    {Object.entries(metrics).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  目標値
                  <input
                    required
                    type="number"
                    min="1"
                    value={target}
                    onChange={(e) => setTarget(e.target.value)}
                  />
                </label>
                <button disabled={!title.trim()} className="accent">
                  目標を追加
                </button>
              </form>
            </section>
          </div>
        ),
      }}
    />
  );
}
