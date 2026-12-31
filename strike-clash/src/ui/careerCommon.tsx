import { ArrowRightLeft, ListOrdered, Trophy } from 'lucide-react';
import type { SportEngineApi } from '../shared/api';
import type { CareerEngineApi } from '../shared/careerApi';
import type {
  CareerState,
  Club,
  DivisionId,
  SeasonAwardSummary,
  SponsorDeal,
  MetaPatchEntry,
} from '../shared/careerTypes';
import type { BalancePatch, ProPlayer } from '../shared/types';
import { CHARACTER_IDS, CHARACTERS } from '../shared/characters';
import { TACTICAL_PRESETS } from '../shared/presets';
import { Meter } from './common';

export interface CareerProps {
  state: CareerState;
  career: CareerEngineApi;
  engine: SportEngineApi;
  club: Club;
  dispatch: CareerEngineApi['dispatch'];
}

export function money(value: number, signed = false) {
  return (
    (value < 0 ? '-' : signed && value > 0 ? '+' : '') + '¥' + Math.abs(value).toLocaleString('ja-JP') + '万'
  );
}
export function phaseLabel({ phase, round, masters, worlds }: CareerState) {
  const bracket = phase === 'masters_cup' ? masters : phase === 'worlds' ? worlds : null;
  const current = bracket?.matches.find((m) => !m.result)?.stage;
  const stage = current ? ' ・ ' + { qf: '準々決勝', sf: '準決勝', final: '決勝' }[current] : '';
  return {
    regular_season: '第' + round + '節',
    masters_cup: 'Masters Cup' + stage,
    playoff: '入替戦',
    worlds: '世界大会' + stage,
    offseason: 'オフシーズン',
  }[phase];
}
export function rank(state: CareerState, club: Club) {
  if (!club.division) return club.region;
  // Promotion can take effect while this season's final table is still on display.
  const division = state.standings.div1.some((row) => row.clubId === club.id) ? 1 : 2;
  const rows = division === 1 ? state.standings.div1 : state.standings.div2;
  const position = rows.findIndex((row) => row.clubId === club.id) + 1;
  return (
    'Div.' +
    division +
    (position ? ' ・ ' + position + '位' : '') +
    (club.division === division ? '' : ' → 来季 Div.' + club.division)
  );
}
export function bestCharacter(p: ProPlayer) {
  return CHARACTER_IDS.reduce((a, b) => (p.mastery[a] >= p.mastery[b] ? a : b));
}
export const growth = { early: '早熟', standard: '標準', late: '晩成', prodigy: '天才' };
const attributes = [
  ['reaction', '反応速度'],
  ['mechanics', '操作精度'],
  ['decision', '判断力'],
  ['tactics', '戦術理解'],
  ['teamwork', 'チーム連携'],
  ['mental', 'メンタル'],
] as const;
export function Ratings({ player, mastery = false }: { player: ProPlayer; mastery?: boolean }) {
  const rows: [string, number, string?][] = mastery
    ? CHARACTER_IDS.map((id) => [CHARACTERS[id].name, player.mastery[id], CHARACTERS[id].primaryColor])
    : attributes.map(([key, label]) => [label, player[key]]);
  return (
    <div>
      {rows.map(([label, value, color]) => (
        <div className="stat" key={label}>
          {label}
          <Meter value={value / 100} color={color} />
          <b>{value}</b>
        </div>
      ))}
    </div>
  );
}

export function SubTabs({
  labels,
  tab,
  select,
}: {
  labels: string[];
  tab: number;
  select: (n: number) => void;
}) {
  return (
    <div className="career-tabs">
      {labels.map((label, i) => (
        <button key={label} aria-pressed={i === tab} onClick={() => select(i)}>
          {label}
        </button>
      ))}
    </div>
  );
}

export function Standings({
  state,
  division,
  compact = false,
}: {
  state: CareerState;
  division: DivisionId;
  compact?: boolean;
}) {
  const rows = division === 1 ? state.standings.div1 : state.standings.div2;
  const zones = division === 1 ? ['world', 'world', '', '', 'playoff', 'relegate'] : ['promote', 'playoff'];
  return (
    <section className="panel">
      <h2>
        <ListOrdered /> Div.{division} 順位表 <small>STANDINGS</small>
      </h2>
      <div className="table-wrap">
        <table className="standings">
          <thead>
            <tr>
              <th>#</th>
              <th>クラブ</th>
              <th>試</th>
              <th>勝</th>
              <th>分</th>
              <th>敗</th>
              {!compact && (
                <>
                  <th>得</th>
                  <th>失</th>
                </>
              )}
              <th>差</th>
              <th>勝点</th>
              {!compact && <th>直近</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.clubId} className={r.isUser ? 'my-row' : undefined}>
                <td className={zones[i]}>{i + 1}</td>
                <td title={r.clubName}>{r.clubName}</td>
                <td>{r.played}</td>
                <td>{r.wins}</td>
                <td>{r.draws}</td>
                <td>{r.losses}</td>
                {!compact && (
                  <>
                    <td>{r.goalsFor}</td>
                    <td>{r.goalsAgainst}</td>
                  </>
                )}
                <td>
                  {r.goalDiff > 0 ? '+' : ''}
                  {r.goalDiff}
                </td>
                <td>
                  <strong>{r.points}</strong>
                </td>
                {!compact && (
                  <td>
                    {r.form.slice(-5).map((v, j) => (
                      <b key={j} className={v === 'W' ? 'up' : v === 'L' ? 'down' : ''}>
                        {v}
                      </b>
                    ))}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="zone-key">
        {division === 1 ? (
          <>
            <span className="world">世界大会</span>
            <span className="relegate">自動降格</span>
          </>
        ) : (
          <span className="promote">自動昇格</span>
        )}
        <span className="playoff">入替戦</span>
      </div>
    </section>
  );
}

export function PatchChips({ patch }: { patch: BalancePatch }) {
  const changed = CHARACTER_IDS.filter((id) => patch.overrides[id]);
  return (
    <div className="c-row">
      {changed.length ? (
        changed.map((id) => {
          const changes = Object.entries(patch.overrides[id]!).map(
            ([key, mult]) => (mult - 1) * (key === 'skillCooldownMult' ? -1 : 1),
          );
          const buff = changes.some((x) => x > 0),
            nerf = changes.some((x) => x < 0);
          return (
            <span key={id} className={'chip ' + (buff && nerf ? 'gold' : buff ? 'up' : 'down')}>
              {buff ? '↑' : ''}
              {nerf ? '↓' : ''}
              {CHARACTERS[id].name}
            </span>
          );
        })
      ) : (
        <span className="chip">全キャラ標準</span>
      )}
    </div>
  );
}
export function MetaPatch({ entry }: { entry: MetaPatchEntry }) {
  return (
    <div className="c-item">
      <div className="spread">
        <b>
          S{entry.season}　{entry.patch.name}
        </b>
        <span className="chip A">{entry.metaTag}</span>
      </div>
      <p>{entry.patch.notes}</p>
      <PatchChips patch={entry.patch} />
      {entry.dominantStyles.length > 0 && (
        <p>主流戦術　{entry.dominantStyles.map((id) => TACTICAL_PRESETS[id].label).join(' / ')}</p>
      )}
    </div>
  );
}

export function Awards({ summary: s, state }: { summary: SeasonAwardSummary; state: CareerState }) {
  const names = (ids: string[]) => ids.map((id) => state.clubs[id]?.name ?? id).join(' / ') || '—';
  return (
    <article className="c-item">
      <h2>
        <Trophy />
        Season {s.season}{' '}
        <span className="chip A">
          自クラブ Div.{s.userDivision} ・ {s.userFinalRank}位　賞金 {money(s.userPrizeTotal)}
        </span>
      </h2>
      <div className="award-grid">
        {[
          ['Div.1 王者', s.div1ChampionName],
          ['Div.2 王者', s.div2ChampionName],
          ['昇格', names(s.promotedClubIds)],
          ['降格', names(s.relegatedClubIds)],
          ['Masters Cup', s.mastersChampionName],
          ['世界王者', s.worldsChampionName],
          ['シーズン MVP', s.seasonMvpHandle + ' ・ ' + s.seasonMvpClubName],
          ['得点王', s.topScorerHandle + ' ・ ' + s.topScorerGoals + '得点'],
        ].map(([label, value]) => (
          <div key={label}>
            <small>{label}</small>
            <b>{value || '—'}</b>
          </div>
        ))}
      </div>
    </article>
  );
}
export function Sponsor({ deal }: { deal: SponsorDeal }) {
  return (
    <div>
      <b className="gold">{deal.name}</b>
      <p>{deal.tagline}</p>
      <div className="c-row">
        <span>毎節 {money(deal.perRoundIncome)}</span>
        <span>勝利 {money(deal.winBonus)}</span>
        <span>優勝 {money(deal.titleBonus)}</span>
      </div>
    </div>
  );
}
export function SponsorOffers({ state, club, dispatch }: Pick<CareerProps, 'state' | 'club' | 'dispatch'>) {
  return (
    <>
      {' '}
      <div className="c-cards">
        {state.sponsorOffers.map((deal) => {
          const eligible = (club.division ?? 1) <= deal.minDivision && club.reputation >= deal.minReputation;
          return (
            <div className="c-tile" key={deal.id}>
              <Sponsor deal={deal} />
              <small>
                {deal.remainingSeasons}年契約 ・ Div.{deal.minDivision}以上 ・ 評判 {deal.minReputation}以上
              </small>
              <button
                disabled={!eligible || state.activeSponsor.id === deal.id}
                aria-pressed={state.activeSponsor.id === deal.id}
                onClick={() => dispatch({ type: 'select_sponsor', sponsorId: deal.id })}
              >
                {state.activeSponsor.id === deal.id
                  ? '契約中'
                  : eligible
                    ? 'スポンサーを選択'
                    : '契約条件未達'}
              </button>
            </div>
          );
        })}
      </div>
      {!state.sponsorOffers.length && <Sponsor deal={state.activeSponsor} />}
    </>
  );
}
export function ContractActions({
  dispatch,
  playerId,
}: Pick<CareerProps, 'dispatch'> & { playerId: string }) {
  return (
    <div className="c-row">
      {([1, 2, 3] as const).map((years) => (
        <button key={years} onClick={() => dispatch({ type: 'renew_contract', playerId, years })}>
          {years}年更新
        </button>
      ))}
      <button className="down" onClick={() => dispatch({ type: 'release_player', playerId })}>
        放出
      </button>
    </div>
  );
}
export function Offers({ state, dispatch }: Pick<CareerProps, 'state' | 'dispatch'>) {
  return (
    <section className="panel">
      <h2>
        <ArrowRightLeft />
        届いているオファー <span className="chip gold">{state.incomingOffers.length}件</span>
      </h2>
      {state.incomingOffers.map((o) => (
        <div className="spread c-item" key={o.id}>
          <div>
            <b>
              {o.playerHandle} → {o.fromClubName}　<span className="gold">{money(o.fee)}</span>
            </b>
            <p>
              {o.message}（第{o.expiresRound}節まで）
            </p>
          </div>
          <div className="c-row">
            <button
              className="primary"
              onClick={() => dispatch({ type: 'respond_transfer_offer', offerId: o.id, accept: true })}
            >
              承諾
            </button>
            <button
              onClick={() => dispatch({ type: 'respond_transfer_offer', offerId: o.id, accept: false })}
            >
              拒否
            </button>
          </div>
        </div>
      ))}
      {!state.incomingOffers.length && <p>現在、移籍オファーはありません。</p>}
    </section>
  );
}
