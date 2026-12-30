import { ChartNoAxesCombined, Newspaper, Package, Siren } from './pixelIcons';
import { CATEGORY_LABELS, MATERIAL_DEFS, PROVISIONAL_CONFIG as C } from '../shared/config';
import type { ItemCategory } from '../shared/types';
import { gold, Heading, Meter, num, percent, rarity, tone, ActiveSection, type UI } from './common';

function Materials({ state: s, send }: UI) {
  return (
    <section className="panel pad materials">
      <Heading>
        <Package />
        資材取引
      </Heading>
      {Object.values(MATERIAL_DEFS).map((m) => (
        <div className="trade entry" key={m.id}>
          <strong title={m.description}>
            {m.name}　<b>{s.materials[m.id]}</b>
          </strong>
          {(['BUY_MATERIAL', 'SELL_MATERIAL'] as const).map((type) => {
            const buy = type === 'BUY_MATERIAL';
            return (
              <div className="row" key={type}>
                <span>
                  {buy ? '購入' : '売却'} {gold(buy ? m.buyPrice : m.sellPrice)}
                </span>
                {[1, 5].map((n) => (
                  <button
                    key={n}
                    title={m.name + (buy ? 'を購入' : 'を売却')}
                    disabled={buy ? s.cash < m.buyPrice * n : s.materials[m.id] < n}
                    onClick={() => send({ type, material: m.id, amount: n })}
                  >
                    {buy ? '+' : '−'}
                    {n}
                  </button>
                ))}
              </div>
            );
          })}
        </div>
      ))}
    </section>
  );
}
function Spark({ history }: { history: number[] }) {
  const data = history.slice(-30);
  const min = Math.min(0.99, ...data),
    max = Math.max(1.01, ...data);
  const y = (n: number) => 34 - (30 * (n - min)) / (max - min);
  const pts = data.map((n, i) => [
    data.length === 1 ? 112 : 4 + (i * 108) / (data.length - 1),
    y(n),
  ]);
  const color = data.at(-1)! >= 1 ? 'var(--mint)' : 'var(--red)';
  return (
    <svg
      className="spark"
      viewBox="0 0 116 38"
      role="img"
      aria-label={'需要推移 ' + data.map(num).join('、')}
    >
      <path d={'M0 ' + y(1) + 'h116'} stroke="#64717c" strokeDasharray="3 3" />
      <polyline points={pts.join(' ')} fill="none" stroke={color} strokeWidth="2" />
      {!!pts.length && <rect x={109} y={pts.at(-1)![1] - 3} width={6} height={6} fill={color} />}
    </svg>
  );
}
function Counter({ state, engine, send, underground = false }: UI & { underground?: boolean }) {
  const items = state.inventory.filter(
    (i) => !i.listedInShopId && !i.equippedByStaffId && !i.lockedByJobId,
  );
  return (
    <section className="panel pad">
      <Heading aside={<small>{items.length} 点</small>}>
        {underground ? '裏値（手数料差引済）' : '相場見積り'}
      </Heading>
      {!items.length && <p>売却できる品はありません。</p>}
      {items.map((i) => {
        const quote = engine.getItemValuation(i.id);
        if (!quote) return null;
        return (
          <div className="entry line lot" key={i.id}>
            <div>
              <strong>
                {i.name} {i.upgradeStage > 0 && '+' + i.upgradeStage}
              </strong>
              <p>
                {CATEGORY_LABELS[i.category]} ・ {rarity[i.rarity]}　品質 {i.quality}　状態{' '}
                {i.condition}
                　潜在 {i.appraised ? i.potential : '?'}
              </p>
            </div>
            <div className="row">
              <b>{gold(underground ? quote.blackMarketPrice : quote.normalPrice)}</b>
              <button
                className="accent"
                aria-label={i.name + 'を売却'}
                onClick={() =>
                  send({
                    type: 'SELL_ITEM',
                    itemId: i.id,
                    channel: underground ? 'black_market' : 'normal',
                  })
                }
              >
                売却
              </button>
            </div>
          </div>
        );
      })}
    </section>
  );
}
function Bulletin(ui: UI) {
  const { market: m, day } = ui.state,
    h = m.blackMarketHeat;
  const active = m.news.filter((n) => n.day <= day && n.day + n.durationDays > day);
  return (
    <div className="columns">
      <div className="stack">
        <section className="panel pad">
          <Heading aside={<small>直近30日まで</small>}>
            <ChartNoAxesCombined />
            市場動向
          </Heading>
          <table>
            <thead>
              <tr>
                <th>分類</th>
                <th>需要推移</th>
                <th>需要</th>
              </tr>
            </thead>
            <tbody>
              {(Object.keys(CATEGORY_LABELS) as ItemCategory[]).map((k) => (
                <tr key={k}>
                  <td>{CATEGORY_LABELS[k]}</td>
                  <td>
                    <Spark
                      history={
                        m.historyByCategory[k].length
                          ? m.historyByCategory[k]
                          : [m.demandByCategory[k]]
                      }
                    />
                  </td>
                  <td className={tone(m.demandByCategory[k] - 1)}>
                    ×{m.demandByCategory[k].toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
      <div className="stack">
        <section className="panel pad">
          <Heading>
            <Newspaper />
            戦況速報
          </Heading>
          {!active.length && <p>新しい報はありません。</p>}
          {active.map((n) => (
            <article key={n.id} className="entry">
              <strong>{n.headline}</strong>
              <p>{n.detail}</p>
              <small>第{n.day}日</small>
            </article>
          ))}
        </section>
        <section className="panel pad">
          <Heading aside={<b>{num(h)} / 100</b>}>
            <Siren />
            裏取引の警戒度
          </Heading>
          <Meter value={h} color="var(--red)" />
          <p>手数料 {percent(C.blackMarketBaseFeeRate + h * C.blackMarketHeatFeeFactor)}</p>
        </section>
      </div>
    </div>
  );
}
export function MarketPanel(ui: UI) {
  return (
    <ActiveSection
      pages={{
        表市場: <Counter {...ui} />,
        裏取引: <Counter {...ui} underground />,
        相場板: <Bulletin {...ui} />,
        資材屋: <Materials {...ui} />,
      }}
    />
  );
}
