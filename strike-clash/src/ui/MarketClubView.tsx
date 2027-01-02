import { useState } from 'react';
import { Briefcase, Building2, GraduationCap, Search, Users, Wallet } from 'lucide-react';
import { computeBaseOvr } from '../shared/presets';
import { CHARACTERS } from '../shared/characters';

import {
  bestCharacter,
  getCharArt,
  RatingBox,
  growth,
  money,
  Offers,
  Ratings,
  Sponsor,
  SponsorOffers,
  SubTabs,
  type CareerProps,
} from './careerCommon';

function ChoiceBar({
  label,
  choices,
  value,
  choose,
}: {
  label: string;
  choices: string[][];
  value: string;
  choose: (id: string) => void;
}) {
  return (
    <div role="group" className="choice-bar" aria-label={label}>
      {choices.map(([key, text]) => (
        <button key={key} aria-pressed={key === value} onClick={() => choose(key)}>
          {text}
        </button>
      ))}
    </div>
  );
}

function Scouting({ state, dispatch }: CareerProps) {
  return (
    <section className="panel">
      <h2>
        <Search />
        スカウト発掘 <span className="chip A">無料調査 残り {state.freeScoutsLeft} 回</span>
      </h2>
      <div className="c-cards">
        {state.scoutPool.map((prospect) => {
          const { id, player: p, scouted, specialistHint, askingFee } = prospect;
          const best = bestCharacter(p);
          const hint = scouted ? best : specialistHint;
          return (
            <article className="c-tile prospect" key={id}>
              <div className="inline">
                <div className={'scout-art' + (scouted ? '' : ' mystery')}>
                  <img src={getCharArt(hint ?? 'kaze')} alt={scouted ? CHARACTERS[best].name : ''} />
                  {!scouted && <b>?</b>}
                </div>
                <div>
                  <strong>{p.handle}</strong> ・ {p.age}歳<div>{prospect.tagHint}</div>
                </div>
              </div>
              <div className="spread">
                <b className="c-cyan">
                  {scouted ? (
                    <>
                      基礎 OVR <RatingBox value={computeBaseOvr(p)} />
                    </>
                  ) : (
                    '推定 OVR ' + prospect.estimatedOvrMin + ' – ' + prospect.estimatedOvrMax
                  )}
                </b>
                <span className="chip">
                  {hint ? CHARACTERS[hint].name : '得意キャラ不明'}
                  {scouted && ' M' + p.mastery[best]}
                </span>
              </div>
              {scouted && (
                <>
                  <Ratings player={p} />
                  <div className="c-row">
                    <b className="gold">
                      潜在能力 <RatingBox value={p.potential} />
                    </b>
                    {growth[p.growthCurve]} ・ 年俸 {money(p.salary)}
                  </div>
                </>
              )}
              <div className="spread">
                <b>獲得費 {money(askingFee)}</b>
                {scouted ? (
                  <button
                    className="primary"
                    onClick={() => dispatch({ type: 'sign_prospect', prospectId: id })}
                  >
                    獲得する
                  </button>
                ) : (
                  <button
                    aria-label="スカウト調査"
                    onClick={() => dispatch({ type: 'scout_prospect', prospectId: id })}
                  >
                    スカウト調査 {state.freeScoutsLeft ? '無料' : '基本料 ' + money(prospect.scoutCost)}
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
      {!state.scoutPool.length && <p>現在、調査できる候補はいません。</p>}
    </section>
  );
}

function Transfers(props: CareerProps) {
  const { state, career, dispatch } = props;
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('ovr');
  const players = Object.values(state.players).filter((p) => p.clubId !== state.userClubId);
  const alumni = players.filter((p) => p.originClubId === state.userClubId);
  function clubName(id: string | null) {
    return id ? state.clubs[id].name : 'フリー';
  }
  const market = players
    .filter((p) => {
      if (p.retiredSeason !== null) return false;
      const club = p.clubId ? state.clubs[p.clubId] : null;
      const division = club ? (club.isInternational ? 'overseas' : String(club.division)) : 'free';
      return (
        (filter === 'all' || filter === division) &&
        [p.player.handle, p.player.name, clubName(p.clubId)]
          .join(' ')
          .toLowerCase()
          .includes(query.trim().toLowerCase())
      );
    })
    .map((p) => ({
      p,
      ovr: computeBaseOvr(p.player),
      price: career.getPlayerMarketInfo(p.id)?.buyPrice,
      best: bestCharacter(p.player),
    }))
    .sort((a, b) => {
      if (sort === 'price') return (a.price ?? Infinity) - (b.price ?? Infinity);
      if (sort === 'age') return a.p.player.age - b.p.player.age;
      if (sort === 'mastery') return b.p.player.mastery[b.best] - a.p.player.mastery[a.best];
      return b.ovr - a.ovr;
    });
  return (
    <>
      <Offers {...props} />
      <section className="panel">
        <h2>
          <GraduationCap />
          出身選手の活躍 <small>ALUMNI</small>
        </h2>
        {alumni.length ? (
          <div className="c-cards">
            {alumni.map((p) => {
              const id = bestCharacter(p.player);
              return (
                <div className="c-tile" key={p.id}>
                  <div className="inline">
                    <img className="market-face" src={getCharArt(id)} alt="" />
                    <div>
                      <b>
                        {p.player.handle} ・ {p.player.age}歳
                      </b>
                      <div>{p.retiredSeason !== null ? '引退' : clubName(p.clubId)}</div>
                    </div>
                  </div>
                  <div>
                    OVR <RatingBox value={computeBaseOvr(p.player)} />　{CHARACTERS[id].name} M
                    {p.player.mastery[id]}
                  </div>
                  <b className="c-cyan">
                    今季　{p.seasonStats.goals} 得点 ・ {p.seasonStats.assists} アシスト ・ MVP{' '}
                    {p.seasonStats.mvpCount}回
                  </b>
                </div>
              );
            })}
          </div>
        ) : (
          <p>自クラブ出身の選手が移籍すると、ここで移籍後の成績を追えます。</p>
        )}
      </section>
      <section className="panel">
        <h2>
          <Users />
          選手市場 <small>{market.length}名</small>
        </h2>
        <div className="market-filters">
          <ChoiceBar
            label="所属で絞り込み"
            value={filter}
            choose={setFilter}
            choices={[
              ['all', 'すべての所属'],
              ['free', 'フリー選手'],
              ['1', 'Div.1'],
              ['2', 'Div.2'],
              ['overseas', '海外'],
            ]}
          />
          <input
            type="search"
            value={query}
            placeholder="選手名・クラブ名で検索"
            aria-label="選手検索"
            onChange={(e) => setQuery(e.target.value)}
          />
          <ChoiceBar
            label="市場の並び順"
            value={sort}
            choose={setSort}
            choices={[
              ['ovr', '基礎 OVR 順'],
              ['mastery', '熟練度順'],
              ['age', '年齢が若い順'],
              ['price', '獲得費が安い順'],
            ]}
          />
        </div>
        <div className="table-wrap long-table">
          <table>
            <thead>
              <tr>
                <th>選手</th>
                <th>所属</th>
                <th>年齢</th>
                <th>基礎 OVR</th>
                <th>最高熟練度</th>
                <th>潜在能力</th>
                <th>年俸</th>
                <th>獲得費</th>
                <th>交渉</th>
              </tr>
            </thead>
            <tbody>
              {market.map(({ p, ovr, price, best }) => (
                <tr key={p.id}>
                  <td>
                    <span className="inline">
                      <img className="market-face" src={getCharArt(best)} alt="" loading="lazy" />
                      {p.player.handle}
                    </span>
                  </td>
                  <td>{clubName(p.clubId)}</td>
                  <td>{p.player.age}</td>
                  <td>
                    <RatingBox value={ovr} />
                  </td>
                  <td>
                    {CHARACTERS[best].name} M{p.player.mastery[best]}
                  </td>
                  <td>
                    <RatingBox value={p.player.potential} />
                  </td>
                  <td>{money(p.player.salary)}</td>
                  <td className="gold">{price == null ? '—' : money(price)}</td>
                  <td>
                    <button
                      disabled={price == null}
                      onClick={() => dispatch({ type: 'buy_player', playerId: p.id })}
                    >
                      獲得オファー
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!market.length && <p>条件に一致する選手はいません。</p>}
      </section>
    </>
  );
}

const specialty = {
  mechanics: '操作技術',
  tactics: '戦術',
  mastery: '熟練度',
  mental: 'メンタル',
  scouting: 'スカウト',
};
function Operations({ state, dispatch, career, club }: CareerProps) {
  const f = career.getFinanceForecast();
  const metrics = [
    ['資金', f.cash],
    ['毎節収入', f.perRoundIncome],
    ['毎節の選手給与', f.perRoundWages],
    ['毎節の運営費', f.perRoundStaffUpkeep],
    ['1節収支見込み', f.perRoundNet],
    ['期末資金見込み', f.projectedSeasonEndCash],
    ['選手年俸総額', f.totalRosterSalary],
    ['コーチ年俸総額', f.totalCoachSalary],
    ['年間施設維持費', f.totalFacilityUpkeep],
  ] as const;
  return (
    <>
      <div className="c-two operations">
        <section className="panel">
          <h2>
            <Wallet />
            財務予測{' '}
            {f.transferFrozen ? (
              <span className="down">移籍凍結中</span>
            ) : (
              f.inDebt && <span className="down">赤字警告</span>
            )}
          </h2>
          <div className="finance-grid">
            {metrics.map(([label, value]) => (
              <div key={label}>
                <small>{label}</small>
                <b className={value < 0 ? 'down' : ''}>{money(value, label === '1節収支見込み')}</b>
              </div>
            ))}
          </div>
        </section>
        <section className="panel">
          <h2>
            <Briefcase />
            契約スポンサー <small>残り {state.activeSponsor.remainingSeasons}年</small>
          </h2>
          <Sponsor deal={state.activeSponsor} />
        </section>
      </div>
      {(state.phase === 'offseason' || state.round === 1) && state.sponsorOffers.length > 0 && (
        <details className="panel">
          <summary>スポンサー候補 ・ 契約変更</summary>
          <SponsorOffers state={state} dispatch={dispatch} club={club} />
        </details>
      )}
      <section className="panel">
        <h2>
          <Building2 />
          クラブ施設
        </h2>
        <div className="c-four">
          {Object.values(state.facilities).map((fac) => (
            <article key={fac.id} className="c-tile">
              <div className="spread">
                <b>{fac.name}</b>
                <b className="c-cyan">Lv.{fac.level}</b>
              </div>
              <div className="level">
                {Array.from({ length: fac.maxLevel }, (_, i) => (
                  <i key={i} className={i < fac.level ? 'lit' : ''} />
                ))}
              </div>
              <p>{fac.effectSummary}</p>
              <span>年間維持費 {money(fac.upkeepPerSeason)}</span>
              <button
                aria-label={fac.nextUpgradeCost === null ? '強化済み MAX' : '強化する'}
                disabled={fac.nextUpgradeCost === null}
                onClick={() => dispatch({ type: 'upgrade_facility', facilityId: fac.id })}
              >
                {fac.nextUpgradeCost === null ? '強化済み MAX' : '強化する ' + money(fac.nextUpgradeCost)}
              </button>
            </article>
          ))}
        </div>
      </section>
      {[true, false].map((hired) => (
        <section className="panel" key={String(hired)}>
          <h2>
            <Users />
            {hired ? '契約コーチ' : 'コーチ候補'} {hired && <small>{state.hiredCoaches.length} / 3</small>}
          </h2>
          <div className="c-cards">
            {(hired ? state.hiredCoaches : state.availableCoaches).map((c) => (
              <article className="c-tile" key={c.id}>
                <div className="spread">
                  <b>{c.name}</b>
                  <span className="chip A">
                    {specialty[c.specialty]} <RatingBox value={c.rating} />
                  </span>
                </div>
                <div>
                  {c.title}
                  <p>{c.description}</p>
                </div>
                <div className="spread">
                  <span>年俸 {money(c.salary)}</span>
                  {hired ? (
                    <button className="down" onClick={() => dispatch({ type: 'fire_coach', coachId: c.id })}>
                      解任
                    </button>
                  ) : (
                    <button
                      disabled={state.hiredCoaches.length >= 3}
                      onClick={() => dispatch({ type: 'hire_coach', coachId: c.id })}
                    >
                      雇用する {money(c.hireFee)}
                    </button>
                  )}
                </div>
              </article>
            ))}
            {hired &&
              Array.from({ length: 3 - state.hiredCoaches.length }, (_, i) => (
                <div className="vacancy" key={i}>
                  空き枠
                </div>
              ))}
          </div>
          {!hired && !state.availableCoaches.length && <p>契約できるコーチはいません。</p>}
        </section>
      ))}
      <section className="panel">
        <h2>
          収支履歴 <small>LEDGER</small>
        </h2>
        <div className="table-wrap long-table">
          <table>
            <thead>
              <tr>
                <th>時期</th>
                <th>内容</th>
                <th>増減</th>
                <th>残高</th>
              </tr>
            </thead>
            <tbody>
              {[...state.ledger]
                .sort((a, b) => b.id - a.id)
                .slice(0, 50)
                .map((l) => (
                  <tr key={l.id}>
                    <td>
                      S{l.season} 第{l.round}節
                    </td>
                    <td>{l.label}</td>
                    <td className={l.amount < 0 ? 'down' : 'up'}>{money(l.amount, true)}</td>
                    <td>{money(l.balanceAfter)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        {!state.ledger.length && <p>取引履歴はありません。</p>}
      </section>
    </>
  );
}
export function MarketClubView(props: CareerProps) {
  const [tab, select] = useState(0);
  return (
    <div className="career c-stack">
      <SubTabs
        labels={['スカウト発掘', '移籍市場・オファー', 'コーチ・施設・財務']}
        tab={tab}
        select={select}
      />
      {tab === 0 ? <Scouting {...props} /> : tab === 1 ? <Transfers {...props} /> : <Operations {...props} />}
    </div>
  );
}
