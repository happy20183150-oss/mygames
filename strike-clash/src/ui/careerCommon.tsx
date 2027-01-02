import { ArrowRightLeft, ListOrdered, Trophy } from 'lucide-react';
import type { SportEngineApi } from '../shared/api';
import type { CareerEngineApi } from '../shared/careerApi';
import type {
  CareerState,
  CareerPlayer,
  Club,
  DivisionId,
  SeasonAwardSummary,
  SponsorDeal,
  MetaPatchEntry,
} from '../shared/careerTypes';
import type { BalancePatch, ProPlayer, CharacterId, EffectiveProfile, TacticalRole } from '../shared/types';
import { CHARACTER_IDS, CHARACTERS } from '../shared/characters';
import { TACTICAL_PRESETS, computeBaseOvr } from '../shared/presets';
import { Meter, Portrait } from './common';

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
          <RatingBox value={value} />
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
              {!compact && <th title="先発4人の平均基礎OVR">OVR</th>}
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
                <td title={r.clubName}>
                  <span className="table-club">
                    <ClubBadge club={state.clubs[r.clubId]} />
                    {r.clubName}
                  </span>
                </td>
                {!compact && (
                  <td>
                    <RatingBox
                      value={
                        state.clubs[r.clubId].starters.reduce(
                          (n, s) => n + computeBaseOvr(state.players[s.playerId].player),
                          0,
                        ) / 4
                      }
                    />
                  </td>
                )}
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
            <div className="c-tile sponsor-card" key={deal.id}>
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

export const getCharArt = (id: CharacterId) => './art/char-' + id + '.png';

export function ClubBadge({ club }: { club: Club }) {
  return (
    <svg className="club-badge" viewBox="0 0 36 40" aria-hidden="true">
      <path
        fill="#081327"
        stroke={club.primaryColor}
        strokeWidth="2"
        d="M2 5 18 1 34 5 32 25 26 33 18 39 10 33 4 25Z"
      />
      <path fill={club.primaryColor} d="M5 8 18 5 31 8 30 13 18 10 6 13ZM7 24 18 29 29 24 18 35Z" />
      <text x="18" y="24" textAnchor="middle" fontWeight="1000" fontSize="15" fill="white">
        {[...club.shortName][0]}
      </text>
    </svg>
  );
}

export function RatingBox({ value }: { value: number }) {
  const score = Math.round(value);
  const color =
    score >= 90
      ? '#22d3ee'
      : score >= 80
        ? '#34d399'
        : score >= 70
          ? '#facc15'
          : score >= 60
            ? '#fb923c'
            : '#fb7185';
  return (
    <b className="rating" style={{ backgroundColor: color }} title={value.toFixed(1)}>
      {score}
    </b>
  );
}
export const roles = {
  auto: ['AUTO', '自動', '#acbbd2'],
  striker: ['STR', 'ストライカー', '#22d3ee'],
  playmaker: ['PLY', '司令塔', '#facc15'],
  enforcer: ['ENF', 'ブレイカー', '#fb7185'],
  sweeper: ['SWP', '守護役', '#34d399'],
} as const;
export function RolePill({ role }: { role: TacticalRole }) {
  const [code, label, color] = roles[role];
  return (
    <span className="role-pill" title={label} style={{ color }}>
      {code}
    </span>
  );
}
export function Condition({ fatigue: f }: { fatigue: number }) {
  const [arrow, color] =
    f < 20
      ? ['↑', '#22d3ee']
      : f < 40
        ? ['↗', '#34d399']
        : f < 60
          ? ['→', '#facc15']
          : f < 75
            ? ['↘', '#fb923c']
            : ['↓', '#fb7185'];
  return (
    <span className="condition" style={{ color }} title={'疲労 ' + Math.round(f)}>
      {arrow}
    </span>
  );
}

// Use the official lineup's fatigue-adjusted player whenever a fixture is ready.
export function matchPlayer(state: CareerState, p: CareerPlayer) {
  const match = state.pendingMatch;
  return (
    match?.config[match.userSide === 'A' ? 'teamA' : 'teamB'].lineup.find((s) => s.player.id === p.player.id)
      ?.player ?? p.player
  );
}

const axes = [
  ['reaction', 'effectiveReaction', '反応'],
  ['mechanics', 'effectiveMechanics', '精度'],
  ['decision', 'effectiveDecision', '判断'],
  ['tactics', 'effectiveTactics', '戦術'],
  ['teamwork', 'effectiveTeamwork', '連携'],
  ['mental', 'effectiveMental', 'メンタル'],
] as const;
export function StatHexRadar({ player, profile }: { player: ProPlayer; profile: EffectiveProfile }) {
  function point(i: number, r: number) {
    const a = (i * Math.PI) / 3;
    return [118 + Math.sin(a) * r, 93 - Math.cos(a) * r];
  }
  const polygon = (value: (i: number) => number) =>
    axes.map((_, i) => point(i, (value(i) * 69) / 115).join(',')).join(' ');
  return (
    <div className="skills-comparison">
      <div className="radar">
        <svg viewBox="0 0 236 186" role="img" aria-label="基礎能力と実効能力の比較">
          {[23, 46, 69, 92, 115].map((r) => (
            <polygon key={r} points={polygon(() => r)} fill="#22d3ee06" stroke="#415575" />
          ))}
          {axes.map(([key, , label], i) => {
            const [x, y] = point(i, 69),
              [tx, ty] = point(i, 84);
            return (
              <g key={key}>
                <line x1="118" y1="93" x2={x} y2={y} stroke="#324662" />
                <text x={tx} y={ty + 4} fill="#d9e8fe" textAnchor="middle" fontSize="12">
                  {label}
                </text>
              </g>
            );
          })}
          <polygon
            points={polygon((i) => profile[axes[i][1]])}
            fill="#22d3ee42"
            stroke="#22d3ee"
            strokeWidth="2"
            className="radar-fill"
          />
          <polygon
            points={polygon((i) => player[axes[i][0]])}
            fill="none"
            stroke="#c1cde0"
            strokeDasharray="4 3"
            strokeWidth="1.6"
          />
        </svg>
        <div>
          <span>基礎</span>
          <span>実効</span>
        </div>
      </div>
      <div className="attribute-list">
        {axes.map(([key, eff, name]) => (
          <div key={key}>
            <span>{name}</span>
            <small>{Math.round(player[key])}</small>
            <RatingBox value={profile[eff]} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function FormationPitch({
  state,
  club,
  engine,
  selected,
  choose,
  swap,
}: Pick<CareerProps, 'state' | 'club' | 'engine'> & {
  selected?: string;
  choose: (id: string, index: number) => void;
  swap?: boolean;
}) {
  return (
    <div className="formation" onClick={selected ? undefined : () => choose(club.starters[0].playerId, 0)}>
      <svg
        viewBox="0 0 400 340"
        preserveAspectRatio="none"
        className="arena-lines"
        aria-hidden="true"
        fill="none"
      >
        <path d="M38 12H362L382 32V308L362 328H38L18 308V32Z M18 170H382 M122 12L137 46H263L278 12 M122 328L137 294H263L278 328" />
        <circle cx="200" cy="170" r="47" />
        <circle cx="200" cy="170" r="39" strokeDasharray="2 5" />
        <path strokeWidth="5" stroke="#fb7185" d="M154 12H246" />
        <path strokeWidth="5" d="M154 328H246" />
        <path strokeDasharray="5 6" d="M200 60 94 170 200 280 306 170Z" />
      </svg>
      {club.starters.map(({ playerId, characterId, role }, i) => {
        const cp = state.players[playerId],
          char = CHARACTERS[characterId];
        const { effectiveOvr } = engine.evaluatePlayerForCharacter(
          matchPlayer(state, cp),
          characterId,
          state.activePatch,
        );
        const ace = club.tactics.aceSlotIndex === i;
        return (
          <button
            className="fighter-node"
            key={playerId}
            aria-pressed={selected ? selected === playerId : undefined}
            title={cp.player.handle + ' ・ ' + char.name + ' ・ ' + roles[role][1]}
            aria-label={
              cp.player.handle + ' ' + char.name + (swap ? ' と交代' : selected ? ' を選択' : ' の編成・育成')
            }
            onClick={(e) => {
              e.stopPropagation();
              choose(playerId, i);
            }}
          >
            <span className="fighter-ring" style={{ color: char.primaryColor }}>
              <Portrait id={characterId} size={54} />
              <Condition fatigue={cp.fatigue} />
              <RatingBox value={effectiveOvr} />
            </span>
            <span className="node-tag">
              <RolePill role={role} />
              <b>
                {ace && <span className="gold">★</span>}
                {cp.player.handle}
              </b>
            </span>
          </button>
        );
      })}
    </div>
  );
}
