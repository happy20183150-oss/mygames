import { useState } from 'react';
import { Store, Hammer } from './pixelIcons';
import {
  CATEGORY_LABELS,
  CROP_DEFS,
  PRODUCT_RECIPES,
  PROVISIONAL_CONFIG as C,
  SHOP_LOCATION_DEFS,
} from '../shared/config';
import {
  Balance,
  gold,
  Heading,
  materials,
  Meter,
  num,
  percent,
  ActiveSection,
  type UI,
} from './common';

export function ShopPanel(ui: UI) {
  const { state: s, send, engine } = ui,
    { shop } = s;

  const [markup, setMarkup] = useState(0),
    [stock, select] = useState('');
  const available = s.inventory.filter(
    (i) => !i.equippedByStaffId && !i.lockedByJobId && !i.listedInShopId,
  );
  const item = available.find((i) => i.id === stock) ?? available[0];
  // Estimate retail from the rounded wholesale quotation. Listing displays the final engine price.
  const quote = item
    ? (engine.getItemValuation(item.id)?.normalPrice ?? 0) /
      ((item.category === 'merchandise' ? 0.42 : 1) *
        (1 - 0.5 * s.market.saturationByCategory[item.category]) *
        (s.unlockedTechs.includes('supply_chain') ? 1.08 : 1))
    : 0;
  return (
    <ActiveSection
      pages={{
        '店頭・出品': (
          <div className="stack">
            <div className="line">
              <h2>
                <Store />
                {shop.isOpen ? SHOP_LOCATION_DEFS[shop.locationId].name : '未開業'}
              </h2>
              {shop.isOpen ? (
                <span>
                  評判 {num(shop.reputation)} / 100　前日販売 {shop.lastDaySalesCount} 点
                </span>
              ) : (
                <small>窓辺の看板から開業できます。</small>
              )}
            </div>
            <section className="panel pad">
              <Heading
                aside={
                  <small>
                    {shop.listings.length} / {C.shopMaxListings} 点
                  </small>
                }
              >
                在庫から出品
              </Heading>
              {item ? (
                <>
                  <select
                    aria-label="出品する商品"
                    value={item.id}
                    onChange={(e) => select(e.target.value)}
                  >
                    {available.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name} ・ 品質 {i.quality} ／ 状態 {i.condition}
                      </option>
                    ))}
                  </select>
                  <label>
                    値付け {markup > 0 ? '+' : ''}
                    {markup}%
                    <input
                      type="range"
                      min="-20"
                      max="40"
                      step="1"
                      value={markup}
                      onChange={(e) => setMarkup(+e.target.value)}
                    />
                  </label>
                  <div className="line">
                    <b>店頭価格 約 {gold(Math.round(quote * (1 + markup / 100)))}</b>
                    <button
                      className="accent"
                      disabled={!shop.isOpen || shop.listings.length >= C.shopMaxListings}
                      onClick={() =>
                        send({ type: 'LIST_SHOP_ITEM', itemId: item.id, markupPercent: markup })
                      }
                    >
                      {shop.isOpen ? '出品' : '開業後に出品'}
                    </button>
                  </div>
                </>
              ) : (
                <p>出品可能な在庫がありません。</p>
              )}
              {!!shop.listings.length && (
                <table>
                  <thead>
                    <tr>
                      <th>出品中</th>
                      <th>日数</th>
                      <th>価格</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shop.listings.map((l) => (
                      <tr key={l.id}>
                        <td>{l.itemName}</td>
                        <td>{l.daysListed}</td>
                        <td>{gold(l.askingPrice)}</td>
                        <td>
                          <button
                            onClick={() => send({ type: 'UNLIST_SHOP_ITEM', listingId: l.id })}
                          >
                            取下げ
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </div>
        ),
        商品開発: (
          <section className="panel pad">
            <Heading>
              <Hammer />
              商品開発
            </Heading>
            {Object.values(PRODUCT_RECIPES).map((r) => (
              <div className="line entry" key={r.id}>
                <div>
                  <b>{r.name}</b>
                  <p>
                    {materials(r.materials)}{' '}
                    {r.requiredCropCategory && '＋' + CROP_DEFS[r.requiredCropCategory].name}
                  </p>
                </div>
                <button onClick={() => send({ type: 'CRAFT_SHOP_PRODUCT', recipeId: r.id })}>
                  製作 {gold(r.cashCost)}
                </button>
              </div>
            ))}
          </section>
        ),
        '立地・収支': (
          <section className="panel pad">
            <Heading
              aside={<b>{shop.isOpen ? SHOP_LOCATION_DEFS[shop.locationId].name : '未開業'}</b>}
            >
              <Store />
              店舗収支
            </Heading>
            <Balance data={shop} />
            <p>
              評判 {num(shop.reputation)} / 100　前日販売 {shop.lastDaySalesCount} 点
            </p>
            <Meter value={shop.reputation} />
            {Object.values(SHOP_LOCATION_DEFS).map((l) => (
              <article key={l.id} className="entry">
                <div className="line">
                  <b>{l.name}</b>
                  <button
                    className="accent"
                    disabled={shop.isOpen && shop.locationId === l.id}
                    onClick={() =>
                      send({
                        type: shop.isOpen ? 'CHANGE_SHOP_LOCATION' : 'OPEN_SHOP',
                        locationId: l.id,
                      })
                    }
                  >
                    {shop.isOpen
                      ? shop.locationId === l.id
                        ? '営業中'
                        : '移転 ' + gold(l.dailyRent)
                      : '開業 ' + gold(C.shopOpenCost)}
                  </button>
                </div>
                <p>
                  賃料 {gold(l.dailyRent)}/日　客足 ×{l.trafficMultiplier}　価格許容度{' '}
                  {percent(l.priceTolerance)}
                </p>
                <small>
                  人気品目　{l.preferredCategories.map((k) => CATEGORY_LABELS[k]).join(' ・ ')}
                </small>
              </article>
            ))}
          </section>
        ),
      }}
    />
  );
}
