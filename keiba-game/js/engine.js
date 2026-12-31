/* G1 ドリームダービー — レースエンジン（DOM非依存・決定論的） */
(function (root) {
  'use strict';

  const Data = (root && root.KeibaData) || (typeof require === 'function' ? require('./data.js') : null);
  if (!Data) throw new Error('KeibaData が読み込まれていません');

  const HORSE_LEN = 2.4;        // 1馬身 (m)
  const LANE_CORNER_W = 0.7;    // コーナーで1レーン外を回るときの実効距離 (m)
  const MAX_LANE = 8.4;
  const FINAL_RUN = 600;        // 勝負どころ（残りm）
  const EARLY_WHIP = 'early';
  const PRO_JOCKEY = '武者小路 匠';
  const BREAK_RUN = 85;         // ゲートを出てから隊列が決まり始めるまで (m)
  const PADDOCK_DELTA = 0.0024; // 当日の気配（好気配／イレ込み）が基礎速度に与える差。新聞にもオッズにも出ない
  const LEGEND_RATE = 0.38;     // 招待対象レースで伝説馬が来る確率（1シーズン平均で約1.5回）
  const RIVAL_LIMIT = { takamatsu: 1, satsuki: 1, derby: 3, teio: 2, tennosho: 3, arima: 3 };
  const MAX_YEN = 9000000000000; // 所持金・払戻・累計の上限（安全な整数の範囲内）

  /* ------------------------------------------------------------------ *
   * 乱数
   * ------------------------------------------------------------------ */
  function hashSeed(seed) {
    if (typeof seed === 'number' && Number.isFinite(seed)) return (Math.floor(seed) ^ Math.floor(seed / 4294967296)) >>> 0;
    const s = String(seed);
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }

  function randomSeed() { return Math.floor(Math.random() * 4294967296) >>> 0; }

  /** mulberry32 ベースの再現可能な乱数。seed省略時はランダム */
  function createRng(seed) {
    const initial = seed === undefined || seed === null ? randomSeed() : hashSeed(seed);
    let a = initial;
    const next = function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    next.seed = initial;
    next.range = (lo, hi) => lo + next() * (hi - lo);
    next.int = (lo, hi) => lo + Math.floor(next() * (hi - lo + 1));
    next.pick = (arr) => arr[Math.floor(next() * arr.length)];
    next.chance = (p) => next() < p;
    next.normal = (mu, sd) => {
      const u = Math.max(1e-12, next());
      return (mu || 0) + (sd === undefined ? 1 : sd) * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * next());
    };
    next.weighted = (items, weightOf) => {
      let total = 0;
      for (const it of items) total += weightOf(it);
      let r = next() * total;
      for (const it of items) { r -= weightOf(it); if (r < 0) return it; }
      return items[items.length - 1];
    };
    next.shuffle = (arr) => {
      const a2 = arr.slice();
      for (let i = a2.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); const t = a2[i]; a2[i] = a2[j]; a2[j] = t; }
      return a2;
    };
    return next;
  }

  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const zStat = (v) => (v - 75) / 10;

  /* ------------------------------------------------------------------ *
   * コース形状
   * ------------------------------------------------------------------ */
  /** スタートからゴールまでを直線・コーナーの区間に分割 */
  function buildSegments(info) {
    const curve = (info.lap - 2 * info.straight) / 2;
    const cycle = [
      { type: 'home', len: info.straight }, { type: 'c34', len: curve },
      { type: 'back', len: info.straight }, { type: 'c12', len: curve }
    ];
    const segs = [];
    let to = info.distance;
    let k = 0;
    let len = info.runIn;
    while (to > 0) {
      const type = cycle[k % 4].type;
      const from = Math.max(0, to - len);
      segs.unshift({ type, from, to, corner: type === 'c34' || type === 'c12' });
      to = from;
      k++;
      len = cycle[k % 4].len;
    }
    return segs;
  }

  function segmentAt(race, dist) {
    const segs = race.segments;
    for (let i = segs.length - 1; i > 0; i--) if (dist >= segs[i].from) return segs[i];
    return segs[0];
  }

  /**
   * ミニマップ用。戻り値は x∈[-1,1]程度, y∈[-h,h]（ホームストレッチが上、進行方向は右）。
   * lane は外側ほど大きい。
   */
  function trackPoint(race, dist, lane) {
    const info = race.info;
    const S = info.straight;
    const C = (info.lap - 2 * S) / 2;
    const R = C / Math.PI;
    let q = (info.runIn + (dist - info.distance)) % info.lap;
    if (q < 0) q += info.lap;
    const r = R + (lane || 0) * 3;
    let x, y;
    if (q < S) { x = -S / 2 + q; y = -r; }
    else if (q < S + C) { const a = -Math.PI / 2 + ((q - S) / C) * Math.PI; x = S / 2 + Math.cos(a) * r; y = Math.sin(a) * r; }
    else if (q < 2 * S + C) { x = S / 2 - (q - S - C); y = r; }
    else { const a = Math.PI / 2 + ((q - 2 * S - C) / C) * Math.PI; x = -S / 2 + Math.cos(a) * r; y = Math.sin(a) * r; }
    const scale = S / 2 + R;
    return { x: x / scale, y: y / scale };
  }

  /* ------------------------------------------------------------------ *
   * 出走馬の生成
   * ------------------------------------------------------------------ */
  const GRADE_IDX = { S: 0, A: 1, B: 2, C: 3, D: 4 };
  const SURFACE_EFFECT = [0.0030, 0.0015, 0, -0.0045, -0.0095];
  const DISTANCE_EFFECT = [0.0022, 0.0011, 0, -0.0032, -0.0070];
  const HEAVY_EFFECT = [0.0060, 0.0030, 0, -0.0045, -0.0090];

  function rollGrade(rng, weights) {
    return rng.weighted(Data.GRADES.map((g, i) => ({ g, w: weights[i] })), (x) => x.w).g;
  }

  function rollStyles(rng) {
    const nige = rng.weighted([{ n: 1, w: 46 }, { n: 2, w: 36 }, { n: 3, w: 18 }], (x) => x.w).n;
    const oikomi = rng.weighted([{ n: 1, w: 45 }, { n: 2, w: 55 }], (x) => x.w).n;
    const rest = 8 - nige - oikomi;
    const senko = Math.ceil(rest / 2) - (rest % 2 && rng.chance(0.5) ? 1 : 0);
    const styles = [];
    for (let i = 0; i < nige; i++) styles.push('逃げ');
    for (let i = 0; i < senko; i++) styles.push('先行');
    for (let i = 0; i < rest - senko; i++) styles.push('差し');
    for (let i = 0; i < oikomi; i++) styles.push('追込');
    return rng.shuffle(styles);
  }

  function rollNames(rng, count) {
    const used = new Set();
    const heads = rng.shuffle(Data.NAME_HEADS);
    const tails = rng.shuffle(Data.NAME_TAILS);
    const names = [];
    for (let i = 0; names.length < count; i++) {
      let name = heads[i % heads.length] + tails[(i * 7 + 3) % tails.length];
      if (rng.chance(0.13)) name = rng.pick(Data.NAME_SPECIALS);
      if (name.length > 10 || used.has(name)) continue;
      used.add(name);
      names.push(name);
    }
    return names;
  }

  function predictPace(horses) {
    const nige = horses.filter((h) => h.style === '逃げ').length;
    const senko = horses.filter((h) => h.style === '先行').length;
    const id = nige >= 3 ? 'high' : nige === 2 ? (senko >= 3 ? 'high' : 'middle') : senko >= 4 ? 'middle' : 'slow';
    const pace = Object.assign({ frontRunners: nige }, Data.PACES[id]);
    if (!nige && id === 'slow') pace.hint = Data.PACE_NO_LEADER_HINT;
    return pace;
  }

  /** 見た目上の地力（スピード指数・近走成績・短評に使用） */
  function baseRating(h, race) {
    const s = h.stats;
    const surf = h.apt[race.surface === '芝' ? 'turf' : 'dirt'];
    const wet = Data.TRACKS[race.track].wet;
    const long = clamp((race.distance - 1200) / 1300, 0, 1);
    return zStat(s.speed) * 0.0042 + zStat(s.burst) * 0.0026 + zStat(s.stamina) * (0.0008 + 0.0020 * long) + zStat(s.guts) * 0.0010 +
      SURFACE_EFFECT[GRADE_IDX[surf]] + DISTANCE_EFFECT[GRADE_IDX[h.apt.distance]] +
      HEAVY_EFFECT[GRADE_IDX[h.apt.heavy]] * wet + h.condition.effect;
  }

  function generateHorses(rng, race) {
    const styles = rollStyles(rng);
    const names = rollNames(rng, 8);
    const jockeys = rng.shuffle(Data.JOCKEYS).slice(0, 8);
    const horses = [];
    for (let i = 0; i < 8; i++) {
      const style = styles[i];
      const level = rng.normal(75, 5);
      const stat = (tilt) => Math.round(clamp(rng.normal(level + tilt, 6), 48, 99));
      const front = style === '逃げ' || style === '先行';
      const stats = {
        speed: stat(front ? 1.5 : 0), stamina: stat(style === '逃げ' ? 2 : 0),
        burst: stat(style === '追込' ? 4 : style === '差し' ? 2.5 : -2.5), guts: stat(front ? 2 : -1)
      };
      const main = rollGrade(rng, [16, 46, 28, 8, 2]);
      const sub = rollGrade(rng, [2, 13, 30, 33, 22]);
      const apt = {
        turf: race.surface === '芝' ? main : sub,
        dirt: race.surface === 'ダート' ? main : sub,
        distance: rollGrade(rng, [18, 40, 28, 11, 3]),
        heavy: rollGrade(rng, [10, 24, 36, 21, 9])
      };
      const wet = Data.TRACKS[race.track].wet;
      const skillPool = Data.SKILLS.filter((s) => (!s.styles || s.styles.includes(style)) && (!s.surface || s.surface === race.surface));
      const skill = rng.weighted(skillPool, (s) => (s.id === 'doronko' ? 0.5 + wet * 1.5 : s.styles ? 2 : 1));
      if (skill.id === 'doronko' && GRADE_IDX[apt.heavy] > 1) apt.heavy = rng.chance(0.5) ? 'S' : 'A';
      if (skill.id === 'sandking' && GRADE_IDX[apt.dirt] > 1) apt.dirt = 'A';
      const h = {
        idx: i, number: i + 1, bracket: i + 1, name: names[i], jockey: jockeys[i],
        sex: rng.chance(0.8) ? '牡' : '牝', age: race.info.id === 'satsuki' || race.info.id === 'derby' ? 3 : rng.int(3, 7),
        coat: rng.weighted(Data.COATS, (c) => c.weight), style, stats, apt,
        condition: rng.weighted(Data.CONDITIONS, (c) => c.weight), skill,
        form: [], mark: '', comment: '', popularity: 0, winProb: 0, rating: 0
      };
      h.rating = baseRating(h, race);
      horses.push(h);
    }
    for (const h of horses) {
      const strength = h.rating - h.condition.effect;
      for (let k = 0; k < 3; k++) h.form.push(Math.round(clamp(rng.normal(4.6 - strength * 330, 2.4), 1, 16)));
    }
    return horses;
  }

  const byId = (list, id) => list.find((x) => x.id === id);

  /** 保存された馬（愛馬・ライバル・伝説馬）を、指定枠の出走馬として組み立てる。枠番と騎手はその枠のものを引き継ぐ */
  function enterHorse(race, idx, src, extra) {
    const old = race.horses[idx];
    const h = {
      idx, number: old.number, bracket: old.bracket, name: src.name, jockey: old.jockey, sex: src.sex, age: src.age,
      coat: byId(Data.COATS, src.coat), style: src.style, stats: Object.assign({}, src.stats),
      apt: { turf: src.apt.turf, dirt: src.apt.dirt, distance: Data.distanceGrade(src.best, race.distance), heavy: src.apt.heavy },
      condition: old.condition, skill: byId(Data.SKILLS, src.skill),
      form: (src.form || old.form).slice(-3), mark: '', comment: '', popularity: 0, winProb: 0, rating: 0
    };
    Object.assign(h, extra);
    h.rating = baseRating(h, race);
    race.horses[idx] = h;
    return h;
  }

  const windFor = (info, seed) => createRng('wind:' + info.id + ':' + seed).weighted(Object.values(Data.WINDS), (w) => w.weight).name;

  /** このレースに出てくるライバル。年齢・馬場・距離が合う馬を実績順に選ぶ */
  function pickRivals(rivals, info) {
    const classic = info.id === 'satsuki' || info.id === 'derby';
    return (rivals || []).filter((r) => (!classic || r.age === 3) && Data.distanceGrade(r.best, info.distance) !== 'D' &&
      GRADE_IDX[r.apt[info.surface === '芝' ? 'turf' : 'dirt']] <= (info.surface === '芝' ? 3 : 2))
      .map((r, i) => ({ r, i })).sort((a, b) => Data.RIVAL_TITLES[b.r.title].rank - Data.RIVAL_TITLES[a.r.title].rank || b.i - a.i)
      .slice(0, RIVAL_LIMIT[info.id]).map((x) => x.r);
  }

  /**
   * Ver 2.0 の出走要素。通常の乱数列とは別の種を使うので、これらが無いレースの内容は変わらない。
   * 愛馬の枠はシードだけで決まり、気配・ライバル・伝説馬は必ずほかの枠に入る（出否を切り替えても他馬の情報は動かない）
   */
  function applySpecials(race, o) {
    race.v2 = true;
    const tag = race.id + ':' + race.seed;
    const rng = createRng('special:' + tag);
    const slots = rng.shuffle(race.horses.map((h) => h.idx));
    race.spareIdx = slots[0];
    race.wind = Data.WINDS[o.wind] ? o.wind : windFor(race.info, race.seed);
    race.mods = { rideStart: !!o.rideStart };
    const [hot, tense] = rng.shuffle(slots.slice(1));       // 愛馬の出否で乱数の消費量が変わる処理より先に決める

    const free = slots.slice(1);
    const pool = Data.LEGENDS.filter((l) => l.races.includes(race.id));
    const visit = rng.chance(LEGEND_RATE); const guest = pool.length ? rng.pick(pool) : null;
    // 同じ名前の主役は1頭だけ（愛馬 → 伝説馬 → ライバルの順に優先）。古いセーブに重複が残っていても戦績が混ざらない
    const stars = new Set(o.owned ? [o.owned.name] : []);
    const claim = (h) => !stars.has(h.name) && !!stars.add(h.name);
    const invited = o.legend === null ? null : byId(Data.LEGENDS, o.legend) || (visit ? guest : null);
    const legend = invited && claim(invited) ? invited : null;
    if (legend) race.legendIdx = enterHorse(race, free.shift(), legend, { legend: true, tag: '伝説', epithet: legend.epithet }).idx;
    for (const r of pickRivals((o.rivals || []).filter(claim), race.info)) enterHorse(race, free.shift(), r, { rival: true, tag: Data.RIVAL_TITLES[r.title].name });
    if (o.owned) {
      race.ownedIdx = enterHorse(race, slots[0], o.owned, {
        owned: true, tag: '★愛馬', condition: byId(Data.CONDITIONS, o.owned.condition), lateRisk: o.owned.lateRisk, pro: !!o.owned.pro
      }).idx;
      if (o.owned.pro) race.horses[race.ownedIdx].jockey = PRO_JOCKEY;
    }

    Object.assign(race.horses[hot], { paddock: 'hot', paddockDelta: PADDOCK_DELTA });
    Object.assign(race.horses[tense], { paddock: 'tense', paddockDelta: -PADDOCK_DELTA });

    // 主役たちと同じ名前の一般馬は改名する
    const taken = new Set([].concat(o.reserved || [], Data.LEGENDS.map((l) => l.name), race.horses.filter((h) => h.tag).map((h) => h.name)));
    for (const h of race.horses) {
      while (!h.tag && (taken.has(h.name) || h.name.length > 10)) h.name = rng.pick(Data.NAME_HEADS) + rng.pick(Data.NAME_TAILS);
      taken.add(h.name);
    }
  }

  function assignPress(rng, race) {
    const seen = race.horses.map((h) => ({ h, v: Math.log(h.winProb) + rng.normal(0, 0.22) })).sort((a, b) => b.v - a.v);
    ['◎', '○', '▲', '△'].forEach((m, i) => { seen[i].h.mark = m; });
    const rest = seen.slice(4);
    rest.sort((a, b) => (b.h.stats.burst + b.h.condition.effect * 3000) - (a.h.stats.burst + a.h.condition.effect * 3000));
    rest[0].h.mark = '☆';

    const wet = Data.TRACKS[race.track].wet;
    const used = new Set();
    for (const h of race.horses) {
      const pools = [Data.COMMENTS[h.style]];
      const surf = h.apt[race.surface === '芝' ? 'turf' : 'dirt'];
      if (h.mark) pools.push(Data.COMMENTS[h.mark], Data.COMMENTS[h.mark]);
      else pools.push(Data.COMMENTS.low, Data.COMMENTS.low);
      if (h.condition.id === 'best') pools.push(Data.COMMENTS.best, Data.COMMENTS.best);
      if (h.condition.id === 'bad') pools.push(Data.COMMENTS.bad, Data.COMMENTS.bad);
      if (wet >= 0.6 && GRADE_IDX[h.apt.heavy] <= 1) pools.push(Data.COMMENTS.mud, Data.COMMENTS.mud, Data.COMMENTS.mud);
      if (wet >= 0.6 && GRADE_IDX[h.apt.heavy] >= 3) pools.push(Data.COMMENTS.mudBad, Data.COMMENTS.mudBad, Data.COMMENTS.mudBad);
      if (GRADE_IDX[surf] >= 3) pools.push(Data.COMMENTS.surfaceBad, Data.COMMENTS.surfaceBad);
      if (GRADE_IDX[h.apt.distance] >= 3) pools.push(Data.COMMENTS.distanceBad, Data.COMMENTS.distanceBad);
      if (h.legend) pools.splice(0, pools.length, [Data.LEGENDS.find((l) => l.name === h.name).comment]);
      else if (h.owned || h.rival) { const p = Data.COMMENTS[h.owned ? 'owned' : 'rival']; pools.push(p, p, p); }
      let text = '';
      for (let tries = 0; tries < 12; tries++) { text = rng.pick(rng.pick(pools)); if (!used.has(text)) break; }
      used.add(text);
      h.comment = text;
    }
  }

  function rollWeather(rng) {
    const w = rng.weighted(Object.values(Data.WEATHERS), (x) => x.weight);
    const track = rng.weighted(Object.keys(w.track), (t) => w.track[t]);
    return { weather: w.name, track };
  }

  /**
   * レースを1つ生成する。
   * opts: { raceIndex | raceId, seed, samples(オッズ算出用試行回数), weather, track }
   * Ver 2.0 の要素は v2: true のときだけ加わる:
   *   { v2, owned(KeibaStable.raceEntry の戻り値), rivals, reserved(使わない馬名), rideStart, wind, legend(id | null) }
   */
  function generateRace(opts) {
    const o = opts || {};
    let info = o.raceId ? Data.RACES.find((r) => r.id === o.raceId) : null;
    if (!info) {
      const n = Data.RACES.length;
      const i = Number.isInteger(o.raceIndex) ? ((o.raceIndex % n) + n) % n : 0;
      info = Data.RACES[i];
    }
    const seed = o.seed === undefined || o.seed === null ? randomSeed() : o.seed;
    const rng = createRng('race:' + info.id + ':' + seed);
    const sky = rollWeather(rng);
    const race = {
      id: info.id, info, seed, name: info.name, surface: info.surface, distance: info.distance,
      weather: Data.WEATHERS[o.weather] ? o.weather : sky.weather,
      track: Data.TRACKS[o.track] ? o.track : sky.track,
      segments: buildSegments(info), horses: [], pace: null, odds: null,
      wind: '無風', mods: {}, ownedIdx: -1, legendIdx: -1
    };
    race.horses = generateHorses(rng, race);
    if (o.v2) applySpecials(race, o);
    race.pace = predictPace(race.horses);
    race.odds = calculateOdds(race, { samples: o.samples, seed: 'odds:' + seed });
    race.horses.forEach((h, i) => { h.winProb = race.odds.prob.win[i]; });
    race.horses.map((h) => h).sort((a, b) => race.odds.win[a.idx] - race.odds.win[b.idx] || b.winProb - a.winProb || a.idx - b.idx)
      .forEach((h, i) => { h.popularity = i + 1; });
    assignPress(rng, race);
    return race;
  }

  /* ------------------------------------------------------------------ *
   * オッズ
   * ------------------------------------------------------------------ */
  const TAKEOUT = { win: 0.15, place: 0.15, quinella: 0.17, wide: 0.17, trifecta: 0.20 };
  const PLACE_POW = [0.85, 0.75];
  const ODDS_CAP = { win: 999.9, place: 99.9, quinella: 2999.9, wide: 499.9, trifecta: 29999.9 };

  function toOdds(prob, type) {
    const raw = (1 - TAKEOUT[type]) / Math.max(prob, 1e-7);
    return clamp(Math.floor(raw * 10 + 1e-9), 11, Math.round(ODDS_CAP[type] * 10)) / 10;
  }

  /** 上位3着までの着順データに Plackett-Luce を当てはめる */
  function fitStrength(orders, n) {
    let g = new Array(n).fill(1 / n);
    const wins = new Array(n).fill(0.35);
    for (const o of orders) for (let k = 0; k < 3; k++) wins[o[k]]++;
    for (let it = 0; it < 14; it++) {
      const den = new Array(n).fill(0.35 * n / 1);
      for (const o of orders) {
        let sum = 0;
        for (let i = 0; i < n; i++) sum += g[i];
        for (let k = 0; k < 3; k++) {
          const inv = 1 / sum;
          for (let j = k; j < n; j++) den[o[j]] += inv;
          sum -= g[o[k]];
        }
      }
      let tot = 0;
      g = g.map((_, i) => { const v = wins[i] / den[i]; tot += v; return v; });
      g = g.map((v) => v / tot);
    }
    return g;
  }

  /**
   * 実際のシミュレーションを多数回まわして勝率を推定し、控除率を差し引いてオッズ化する。
   * 1着はシミュレーション頻度と強さモデルの平均、2・3着はモデルの条件付き確率を使う。
   * opts.rideIdx を渡すと、その馬に人が乗る前提のオッズになる:
   *  - 騎乗馬がらみの馬券は「標準的に上手い騎乗」での勝率で値付けする
   *  - 騎乗馬を含まない馬券は「騎乗馬が凡走した場合」で値付けし、わざと負けて他馬で儲ける抜け道をふさぐ
   */
  function calculateOdds(race, opts) {
    const o = opts || {};
    const samples = clamp(Math.floor(o.samples || 220), 20, 5000);
    const base = o.seed === undefined ? 'odds:' + race.seed : o.seed;
    const n = race.horses.length;
    const rideIdx = Number.isInteger(o.rideIdx) && o.rideIdx >= 0 && o.rideIdx < n ? o.rideIdx : -1;
    const orders = [];
    for (let s = 0; s < samples; s++) {
      const sim = createSim(race, { seed: base + ':' + s, fixedDt: 0.125, silent: true, market: true, playerIdx: rideIdx, pilot: rideIdx >= 0 ? referencePilot(REFERENCE_RIDES[s % REFERENCE_RIDES.length]) : null });
      orders.push(sim.runToEnd().order);
    }
    const market = priceOrders(orders, n, base);
    if (rideIdx < 0) return market;
    const without = priceOrders(orders.map((ord) => ord.filter((i) => i !== rideIdx).concat(rideIdx)), n, base);
    for (const type of Data.BET_KEYS) for (const k of Object.keys(market[type])) {
      if (String(k).split('-').includes(String(rideIdx))) continue;
      market[type][k] = without[type][k]; market.prob[type][k] = without.prob[type][k];
    }
    market.rideIdx = rideIdx;
    return market;
  }

  /** 騎乗時オッズの基準になる騎乗。仕掛け(push)とムチ開始(whip)の残り距離を変えた3通りを混ぜ、熱をためずに一定間隔でムチを入れる */
  const REFERENCE_RIDES = [{ push: 600, whip: 600 }, { push: 700, whip: 400 }, { push: 600, whip: 250 }];
  function referencePilot(plan) {
    let next = 0;
    return (sim, r, rem) => {
      if (rem > plan.push) return;
      if (r.pace < 1) sim.command('paceUp');
      if (rem <= plan.whip && sim.t >= next && r.heat < 62) { sim.command('whip'); next = sim.t + 1.7; }
    };
  }

  const rideOddsCache = new WeakMap();
  /** 騎乗モード用オッズ。同じレース・同じ騎乗馬なら常に同じ値（計算は初回のみ） */
  function rideOdds(race, rideIdx, opts) {
    let list = rideOddsCache.get(race);
    if (!list) { list = {}; rideOddsCache.set(race, list); }
    if (!list[rideIdx]) list[rideIdx] = calculateOdds(race, Object.assign({ seed: 'ride:' + race.seed + ':' + rideIdx, rideIdx }, opts));
    return list[rideIdx];
  }

  /** 着順サンプル → 確率とオッズ */
  function priceOrders(orders, n, base) {
    const samples = orders.length;
    const g = fitStrength(orders, n);
    const winCount = new Array(n).fill(0);
    const top3 = new Array(n).fill(0);
    for (const ord of orders) { winCount[ord[0]]++; for (let k = 0; k < 3; k++) top3[ord[k]]++; }

    // 世間の評価のブレ（わずかに妙味のある馬が生まれる）
    const rng = createRng(base + ':public');
    let w = g.map((v, i) => (0.5 * v + 0.5 * (winCount[i] + 0.5) / (samples + n / 2)) * Math.exp(rng.normal(0, 0.06)));
    const wt = w.reduce((a, b) => a + b, 0);
    w = w.map((v) => Math.max(0.002, v / wt));

    // 2・3着は実力差が縮まる（人気薄が食い込みやすい）ぶんを指数で補正
    const g2 = g.map((v) => Math.pow(v, PLACE_POW[0]));
    const g3 = g.map((v) => Math.pow(v, PLACE_POW[1]));
    const sum2 = g2.reduce((a, b) => a + b, 0);
    const sum3 = g3.reduce((a, b) => a + b, 0);

    const placeP = new Array(n).fill(0);
    const quinella = {}; const wide = {}; const trifecta = {};
    const pq = {}; const pw = {}; const pt = {};
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { pq[i + '-' + j] = 0; pw[i + '-' + j] = 0; }
    const pk = (a, b) => (a < b ? a + '-' + b : b + '-' + a);
    for (let i = 0; i < n; i++) {
      const s1 = sum2 - g2[i];
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        const p2 = w[i] * g2[j] / s1;
        pq[pk(i, j)] += p2;
        const s2 = sum3 - g3[i] - g3[j];
        for (let k = 0; k < n; k++) {
          if (k === i || k === j) continue;
          const p3 = p2 * g3[k] / s2;
          pt[i + '-' + j + '-' + k] = p3;
          placeP[i] += p3; placeP[j] += p3; placeP[k] += p3;
          pw[pk(i, j)] += p3; pw[pk(i, k)] += p3; pw[pk(j, k)] += p3;
        }
      }
    }
    const placeMix = placeP.map((p, i) => 0.6 * p + 0.4 * (top3[i] + 1) / (samples + n / 3));
    for (const k in pq) { quinella[k] = toOdds(pq[k], 'quinella'); wide[k] = toOdds(pw[k], 'wide'); }
    for (const k in pt) trifecta[k] = toOdds(pt[k], 'trifecta');
    return {
      win: w.map((p) => toOdds(p, 'win')),
      place: placeMix.map((p) => toOdds(p, 'place')),
      quinella, wide, trifecta,
      prob: { win: w, place: placeMix, quinella: pq, wide: pw, trifecta: pt }
    };
  }

  /* ------------------------------------------------------------------ *
   * 馬券
   * ------------------------------------------------------------------ */
  function validatePicks(type, picks) {
    const def = typeof type === 'string' && Object.prototype.hasOwnProperty.call(Data.BET_TYPES, type) ? Data.BET_TYPES[type] : null;
    if (!def) return { ok: false, error: '馬券の種類が正しくありません' };
    if (!Array.isArray(picks) || picks.length !== def.picks) return { ok: false, error: def.picks + '頭選んでください' };
    for (const p of picks) if (!Number.isInteger(p) || p < 0 || p > 7) return { ok: false, error: '存在しない馬番です' };
    if (new Set(picks).size !== picks.length) return { ok: false, error: '同じ馬を重複して選べません' };
    return { ok: true };
  }

  /** bet: { type, picks:[0始まりの馬index], stake } */
  function validateBet(bet, bankroll) {
    if (!bet || typeof bet !== 'object') return { ok: false, error: '馬券データが不正です' };
    const v = validatePicks(bet.type, bet.picks);
    if (!v.ok) return v;
    const s = bet.stake;
    if (typeof s !== 'number' || !Number.isFinite(s)) return { ok: false, error: '金額を入力してください' };
    const unit = Data.ECONOMY.minUnit;
    if (s < unit) return { ok: false, error: '金額は' + unit + '円以上にしてください' };
    if (!Number.isSafeInteger(s) || s % unit !== 0) return { ok: false, error: '金額は' + unit + '円単位で入力してください' };
    if (bankroll !== undefined && !(s <= bankroll)) return { ok: false, error: '所持金が足りません' };
    return { ok: true };
  }

  function pickKey(type, picks) {
    const def = Data.BET_TYPES[type];
    return (def.ordered ? picks : picks.slice().sort((a, b) => a - b)).join('-');
  }

  function getOdds(odds, type, picks) {
    if (!validatePicks(type, picks).ok) return null;
    const v = odds[type][pickKey(type, picks)];
    return typeof v === 'number' ? v : null;
  }

  /** 浮動小数誤差を避けて整数で払戻計算（円未満切り捨て・上限 MAX_YEN） */
  function payoutFor(stake, oddsValue) {
    const tenths = Math.round(oddsValue * 10);
    if (!(stake > 0) || !(tenths > 0) || !Number.isFinite(stake) || !Number.isFinite(tenths)) return 0;
    const raw = stake * tenths;
    const pay = raw > Number.MAX_SAFE_INTEGER ? Number(BigInt(Math.floor(stake)) * BigInt(tenths) / BigInt(10)) : Math.floor(raw / 10);
    return Math.min(MAX_YEN, pay);
  }

  /** order: 着順に並んだ馬index配列 */
  function isHit(type, picks, order) {
    if (!validatePicks(type, picks).ok || !Array.isArray(order) || order.length < 3) return false;
    const top3 = order.slice(0, 3);
    switch (type) {
      case 'win': return picks[0] === order[0];
      case 'place': return top3.includes(picks[0]);
      case 'quinella': return picks.includes(order[0]) && picks.includes(order[1]);
      case 'wide': return top3.includes(picks[0]) && top3.includes(picks[1]);
      case 'trifecta': return picks.every((p, i) => p === order[i]);
      default: return false;
    }
  }

  function settleTicket(ticket, order, odds) {
    const v = validateBet(ticket);
    if (!v.ok) return { ticket, hit: false, odds: 0, payout: 0, error: v.error };
    const value = getOdds(odds, ticket.type, ticket.picks);
    const hit = isHit(ticket.type, ticket.picks, order);
    return { ticket, hit, odds: value, payout: hit ? payoutFor(ticket.stake, value) : 0 };
  }

  function settleTickets(tickets, order, odds) {
    const lines = (tickets || []).map((t) => settleTicket(t, order, odds));
    const staked = lines.reduce((a, l) => a + (l.error ? 0 : l.ticket.stake), 0);
    const paid = Math.min(MAX_YEN, lines.reduce((a, l) => a + l.payout, 0));
    return { lines, staked, paid, profit: paid - staked, hits: lines.filter((l) => l.hit).length };
  }

  function jockeyPrize(race, rank) {
    return rank >= 1 && rank <= 3 ? race.info.prize[rank - 1] : 0;
  }

  /* ------------------------------------------------------------------ *
   * 表示用フォーマッタ
   * ------------------------------------------------------------------ */
  const MARGINS = [
    [0.12, 'ハナ'], [0.24, 'アタマ'], [0.4, 'クビ'], [0.625, '1/2馬身'], [0.875, '3/4馬身'], [1.125, '1馬身'],
    [1.375, '1 1/4馬身'], [1.625, '1 1/2馬身'], [1.875, '1 3/4馬身'], [2.25, '2馬身'], [2.75, '2 1/2馬身'],
    [3.25, '3馬身'], [3.75, '3 1/2馬身'], [4.5, '4馬身'], [5.5, '5馬身'], [6.5, '6馬身'], [7.5, '7馬身'],
    [8.5, '8馬身'], [9.5, '9馬身'], [10.5, '10馬身']
  ];
  /** 馬身差 → JRA式着差表記 */
  function formatMargin(lengths) {
    if (typeof lengths !== 'number' || Number.isNaN(lengths)) return '—';
    const l = Math.max(0, lengths);
    for (const m of MARGINS) if (l < m[0]) return m[1];
    return '大差';
  }

  /** 秒 → 1:58.4 */
  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return '--.-';
    const tenths = Math.round(sec * 10);
    const m = Math.floor(tenths / 600);
    const s = Math.floor((tenths % 600) / 10);
    return (m ? m + ':' + String(s).padStart(2, '0') : String(s)) + '.' + (tenths % 10);
  }

  /** 秒 → 59秒8 */
  function speakTime(sec) {
    const tenths = Math.round(sec * 10);
    const m = Math.floor(tenths / 600);
    const s = Math.floor((tenths % 600) / 10);
    return (m ? m + '分' + String(s).padStart(2, '0') : s) + '秒' + (tenths % 10);
  }

  const formatYen = (n) => '¥' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');

  /* ------------------------------------------------------------------ *
   * レースシミュレーション
   * ------------------------------------------------------------------ */
  /** gap: 先頭との理想差(m) / spurt: 自然な仕掛け(残りm) / brk: ゲート直後の速さ / hurry: 早仕掛けで余分に使うスタミナ率 */
  const STYLE_PARAM = {
    '逃げ': { gap: 0, gapSd: 1.2, peak: 0.004, spurt: 420, brk: 0.016, hurry: 0.08 },
    '先行': { gap: 5, gapSd: 2.0, peak: 0.0085, spurt: 460, brk: 0.004, hurry: 0.10 },
    '差し': { gap: 12, gapSd: 2.6, peak: 0.0125, spurt: 540, brk: -0.012, hurry: 0.12 },
    '追込': { gap: 18, gapSd: 3.0, peak: 0.0160, spurt: 590, brk: -0.022, hurry: 0.14 }
  };
  const PACE_BASE = { slow: 0.991, middle: 0.999, high: 1.007 };
  const DRAIN = 0.95;
  const WHIP = { speed: 0.018, energy: 0.0062, dur: 1.8 };
  /** 最後の直線の風。solo は前に馬がいない（風よけがない）馬だけが受ける速度・消耗、fast は純粋なスピードの効き */
  const WIND = {
    '向かい風': { all: -0.004, solo: -0.007, soloDrain: 1.14, fast: 0 },
    '追い風': { all: 0.004, solo: 0.0015, soloDrain: 0.92, fast: 0.0022 }
  };
  const PRO_DRIVE = 0.0025;     // 名手に依頼したときの追いの上乗せ
  const AI_DRIVE = 0.007;       // 直線でAI騎手が追うぶんの伸び

  /**
   * opts: { seed, fixedDt, silent, playerIdx, pilot(sim, runner, 残りm), market(オッズ算出用。当日の気配を含めない) }
   *  - step(dt) は実時間差分を受け取り、固定刻みで進める（フレームレート非依存）
   *  - playerIdx を指定すると command() で騎乗操作できる
   */
  function createSim(race, opts) {
    const o = opts || {};
    const D = race.distance;
    const rng = createRng(o.seed);
    const fixedDt = Number.isFinite(o.fixedDt) ? clamp(o.fixedDt, 1 / 120, 0.2) : 1 / 30;
    const silent = !!o.silent;
    const playerIdx = Number.isInteger(o.playerIdx) && o.playerIdx >= 0 && o.playerIdx < race.horses.length ? o.playerIdx : -1;
    const pilot = playerIdx >= 0 && typeof o.pilot === 'function' ? o.pilot : null;
    const wet = Data.TRACKS[race.track].wet;
    const turf = race.surface === '芝';
    const segs = race.segments;
    const cornerR = (race.info.lap - 2 * race.info.straight) / 2 / Math.PI;
    const sprint = D < 1600;
    const Vb = D / (race.info.par - 1.1) * Data.TRACKS[race.track].speed[race.surface] * (sprint ? 0.990 : 0.997);
    const drainK = DRAIN * (sprint ? 0.93 : 1);
    const longness = clamp((D - 1200) / 1300, 0, 1);
    const paceNoise = PACE_BASE[race.pace.id] + rng.normal(0, 0.0035);
    const paceRun = paceNoise + (sprint ? 0.026 : 0);       // 短距離は前半から流れる
    // 速い流れほど後方待機組の末脚が生き、遅い流れでは前が止まらない
    const paceBias = clamp((paceNoise - PACE_BASE.middle) / 0.008, -1.2, 1.2);
    const wind = WIND[race.wind] || null;                   // 無風なら null
    const lastCorner = segs.reduce((a, s) => (s.type === 'c34' ? s : a), null);

    const sim = {
      race, playerIdx, t: 0, alpha: 1, finished: false, finishCount: 0, leaderDist: 0,
      events: [], runners: [], ranking: [], step, command, runToEnd, result, finishSnapshot: () => finishSnap
    };

    const emit = (type, idx, extra) => { if (!silent) sim.events.push(Object.assign({ t: sim.t, type, idx }, extra)); };

    sim.runners = race.horses.map((h, i) => {
      const p = STYLE_PARAM[h.style];
      const surf = h.apt[turf ? 'turf' : 'dirt'];
      const ability = 0.74 * (zStat(h.stats.speed) * 0.0032 + SURFACE_EFFECT[GRADE_IDX[surf]] + DISTANCE_EFFECT[GRADE_IDX[h.apt.distance]] +
        HEAVY_EFFECT[GRADE_IDX[h.apt.heavy]] * wet + h.condition.effect);
      const late = rng.chance(i === playerIdx && race.mods && race.mods.rideStart ? 0 : h.lateRisk === undefined ? 0.045 : h.lateRisk);
      const paddock = o.market ? 0 : h.paddockDelta || 0;
      return {
        idx: i, horse: h, style: h.style,
        dist: 0, prevDist: 0, lane: i * 1.05, prevLane: i * 1.05, targetLane: i * 1.05, v: 0, rank: i + 1,
        base: Vb * (1 + ability + paddock + rng.normal(0, 0.0068)),
        peak: (sprint ? 0.022 : 0.050) + zStat(h.stats.burst) * 0.0052 + p.peak * (1 + 0.3 * paceBias) + rng.normal(0, 0.0095),
        cap: 1 + zStat(h.stats.stamina) * (0.018 + 0.026 * longness),
        guts: zStat(h.stats.guts),
        gap: Math.max(0, p.gap + rng.normal(0, p.gapSd)),
        spurtAt: p.spurt + rng.normal(0, 25) + (race.info.runIn < 350 ? 20 : 0),
        startDelay: (late ? rng.range(0.45, 0.8) : rng.range(0.02, 0.2)), late,
        energy: 1, noise: 0, noiseAt: 0, thinkAt: 1 + i * 0.05,
        boostUntil: -1, boostAmt: 0, boostKind: '', skillFired: false, skillReady: rng.chance(0.78), skillUntil: -1,
        blocked: 0, blockedNow: false, blockedSaid: false, tiredSaid: false, chargeSaid: false, lateSaid: false, finishSaid: false,
        finished: false, finishTime: 0, finishV: 0, at600: null, rank600: 0,
        // 騎乗操作
        ride: i === playerIdx, pace: 0, manualLane: false, whips: 0, heat: 0, overheatUntil: -1, whipUntil: -1, whipAt: -9, rideSpurtSaid: false,
        // レース振り返り用の記録
        burn: 0, stuck: 0, wide: 0, badGround: 0, overheats: 0, pushRem: null, emptyRem: null
      };
    });
    const R = sim.runners;
    const n = R.length;
    const order = R.map((_, i) => i);
    sim.ranking = order;
    const nearBuf = new Array(n);
    let acc = 0;
    let finishSnap = null;                                  // 1着馬がゴールした瞬間の全馬の位置
    let started = false;
    let leadIdx = -1; let leadSaid = -99; let duelSaid = -99;
    const flags = {};

    function sortOrder() {
      for (let a = 1; a < n; a++) {
        const x = order[a]; let b = a - 1;
        while (b >= 0 && ahead(x, order[b])) { order[b + 1] = order[b]; b--; }
        order[b + 1] = x;
      }
      for (let a = 0; a < n; a++) R[order[a]].rank = a + 1;
    }
    function ahead(i, j) {
      const a = R[i]; const b = R[j];
      if (a.finished !== b.finished) return a.finished;
      if (a.finished) return a.finishTime < b.finishTime || (a.finishTime === b.finishTime && i < j);
      return a.dist > b.dist;
    }

    function fireSkill(r) {
      const s = r.horse.skill;
      r.skillFired = true;
      if (s.speed > 0) { r.boostUntil = sim.t + s.dur; r.boostAmt = s.speed; r.boostKind = 'skill'; }
      r.skillUntil = sim.t + s.dur;
      r.energy = Math.min(1.1, r.energy + s.energy);
      emit('skill', r.idx, { skill: s.name });
    }

    /** AIのスキル発動条件 */
    function skillCondition(r, rem) {
      switch (r.horse.skill.id) {
        case 'rocket': return r.dist > 180 && r.dist < 600;
        case 'mypace': return r.dist > D * 0.45 && rem > 500;
        case 'nimaigoshi': return rem < 320 && r.rank <= 4 && neighbor(r, 2.6) >= 0;
        case 'nukedashi': return rem < 400 && r.rank <= 6;
        case 'startdash': return r.dist > 4;
        case 'uchirachi': return rem < 400 && r.lane < 2.6;
        case 'ootoikki': return rem < 420 && r.lane > 1.8;
        case 'chokusen': return rem < 440 && r.rank >= 4;
        case 'makuri': return rem < 720 && rem > 300 && r.rank >= 3;
        case 'doronko': return wet >= 0.6 && rem < 500;
        case 'sandking': return !turf && rem < 500;
        case 'heart': return rem < 800;
        case 'makenki': return rem < 350 && neighbor(r, 1.8) >= 0;
        case 'stardust': return rem < 215;
        default: return false;
      }
    }
    function neighbor(r, range) {
      for (let j = 0; j < n; j++) if (j !== r.idx && Math.abs(R[j].dist - r.dist) < range && Math.abs(R[j].lane - r.lane) < 2.2) return j;
      return -1;
    }

    /** 指定レーンへ動く余地があるか */
    function laneFree(r, lane) {
      const dir = Math.sign(lane - r.lane);
      for (let j = 0; j < n; j++) {
        if (j === r.idx) continue;
        const q = R[j];
        if (Math.abs(q.dist - r.dist) >= HORSE_LEN * 1.02) continue;
        const d = q.lane - r.lane;
        if (dir * d <= 0 && Math.abs(d) > 0.05) continue;
        if (Math.abs(q.lane - lane) < 0.88) return false;
      }
      return true;
    }

    function think(r, rem, corner) {
      const final = rem < r.spurtAt + 60;
      const toCorner = corner ? 0.22 : 0.09;
      const wide = r.style === '差し' || r.style === '追込';
      const look = final ? 13 : 7;
      let near = 0;
      for (let k = r.rank - 2; k >= 0; k--) {
        const g = R[order[k]].dist - r.dist;
        if (g > look) break;
        if (g > 0.5) nearBuf[near++] = R[order[k]];
      }
      let best = r.targetLane; let bestCost = Infinity;
      const reach = final ? 2 : 1;
      for (let k = -reach; k <= reach; k++) {
        const L = clamp(r.lane + k, 0, MAX_LANE);
        let cost = L * (final ? (corner ? 0.18 : 0.02) : toCorner) + Math.abs(k) * 0.07;
        if (final && !corner && wet > 0.6 && turf) cost += Math.max(0, 2 - L) * 0.16;   // 荒れた内を嫌う
        if (final && !corner && r.horse.skill.id === 'uchirachi') cost += L * 0.25;
        if (final && !corner && r.horse.skill.id === 'ootoikki') cost -= Math.min(L, 4) * 0.12;
        for (let j = 0; j < near; j++) {
          const q = nearBuf[j];
          if (Math.abs(q.lane - L) < 0.95) {
            const g = q.dist - r.dist;
            const slower = final ? clamp((r.v - q.v) * 0.4 + 0.6, 0.25, 1.6) : 0.3;
            cost += (1 - g / 16) * slower * (final ? (wide ? 1.25 : 1.05) : 0.5);
          }
        }
        if (k !== 0 && !laneFree(r, L)) cost += 5;
        if (cost < bestCost - 1e-9) { bestCost = cost; best = L; }
      }
      r.targetLane = best;
    }

    function tick(dt) {
      sim.t += dt;
      const t = sim.t;
      if (!started) { started = true; emit('start', -1); }
      if (pilot && !R[playerIdx].finished) pilot(sim, R[playerIdx], D - R[playerIdx].dist);
      sortOrder();
      const lead = R[order[0]];
      const leadDist = Math.max(lead.dist, 0);
      const second = R[order[1]];
      // 控えたい馬がたまたま先頭にいるあいだは、隊列の基準をその馬の理想差ぶん前に置き、行きたい馬に追い抜かせる
      const reluctant = lead.gap > 3 && D - lead.dist > Math.max(lead.spurtAt, FINAL_RUN) && !(lead.ride && lead.pace > 0);
      const front = leadDist + (reluctant ? lead.gap : 0);
      const contest = lead.style === '逃げ' && second.style === '逃げ' && lead.dist - second.dist < 4;

      for (let i = 0; i < n; i++) {
        const r = R[i];
        r.prevDist = r.dist; r.prevLane = r.lane;
        const rem = D - r.dist;

        if (r.finished) {                                   // ゴール後は流す
          r.v = Math.max(9, r.v - 1.5 * dt);
          r.dist += r.v * dt;
          continue;
        }
        if (t < r.startDelay) continue;
        if (r.late && !r.lateSaid) { r.lateSaid = true; emit('late', i); }

        const seg = segAt(r.dist);
        if (t >= r.noiseAt) { r.noise = rng.normal(0, 0.0036); r.noiseAt = t + 2; }

        // --- 目標速度 ---
        let vt;
        let drain = 1;
        const manualFinal = r.ride && rem <= FINAL_RUN;
        const final = r.ride ? manualFinal : rem < r.spurtAt;
        if (final) {
          const need = drainK * 1.3 / D * Math.max(rem, 30);
          // 騎乗馬は鞍上が追うぶん、脚が減っても急には止まらない
          let eff = r.ride ? clamp(0.85 + 0.15 * r.energy / need, 0.85, 1.18) : clamp(0.25 + 0.75 * r.energy / need, 0.42, 1.18);
          if (r.ride) eff *= r.pace > 0 ? 0.94 : r.pace < 0 ? 0.2 : 0.66;
          else if (rem < 300) eff *= 1 + r.guts * 0.012;
          if (r.ride && r.pace > 0 && rem < 300) eff *= 1 + r.guts * 0.012;
          vt = r.base * (1 + r.peak * eff);
        } else if (i === order[0]) {
          vt = Vb * paceRun * (1 + 0.45 * (r.base / Vb - 1));
          if (r.gap > 3) vt *= 0.988;                         // 本来控える馬は無理に行かない
          if (contest) { vt *= 1.006; drain *= 1.05; }
          else if (r.style === '逃げ' && race.pace.id === 'slow') drain *= 0.965;
        } else {
          const want = front - r.gap;
          vt = lead.v + clamp((want - r.dist) * 0.08, -0.7, 0.75);
          vt = Math.min(Math.max(vt, 0), Vb * (sprint ? 1.06 : 1.035));
          if (r.style === '逃げ' && contest) drain *= 1.05;
        }
        if (!final && r.dist < BREAK_RUN) {                   // ゲート直後は先頭を待たず各馬が自分の脚で出る
          const free = lead.v < Vb * 0.72 ? 1 : clamp((BREAK_RUN - r.dist) / 35, 0, 1);
          vt += (Vb * paceRun * (1 + STYLE_PARAM[r.style].brk) - vt) * free;
        }
        let hurry = 0;
        if (r.ride && !final) {
          if (r.pace > 0) {                                   // 脚質ごとの仕掛けどころより早いほど余計に消耗する
            vt = Math.max(vt * 1.012, r.base * 1.022);
            hurry = 0.02 + STYLE_PARAM[r.style].hurry * clamp((rem - STYLE_PARAM[r.style].spurt - 100) / 400, 0, 1);
            drain *= 1 + hurry;
          } else if (r.pace < 0) { vt *= 0.978; }
        }
        if (r.ride && r.pace > 0 && r.pushRem === null) r.pushRem = rem;
        if (!r.ride && rem < 400) vt *= 1 + AI_DRIVE + (r.horse.pro ? PRO_DRIVE : 0);
        vt *= 1 + r.noise;
        if (r.energy <= 0) {                                  // 早仕掛けで脚を使った馬ほど止まり方が大きい
          if (r.emptyRem === null) r.emptyRem = rem;
          vt *= 1 - clamp(-r.energy * (1 + r.burn * 8), 0, 0.034 - r.guts * 0.005 + Math.min(0.04, r.burn));
        }

        // --- スキル・ムチ ---
        if (!r.skillFired && (r.ride ? r.horse.skill.kind === 'passive' : r.skillReady) && skillCondition(r, rem)) fireSkill(r);
        if (t < r.boostUntil) vt *= 1 + r.boostAmt;
        if (t < r.whipUntil) vt *= 1 + WHIP.speed;
        if (t < r.overheatUntil) vt *= 0.975;
        if (r.heat > 0) r.heat = Math.max(0, r.heat - 16 * dt);

        // --- 馬場の荒れた内 ---
        if (final && !seg.corner && wet > 0.6 && turf && r.lane < 1.6) { vt *= 0.9945; r.badGround += dt; }

        // --- 前が壁・スリップストリーム ---
        let draft = false; let capV = Infinity;
        for (let k = r.rank - 2; k >= 0; k--) {               // 着順順なので前の馬だけ見ればよい
          const q = R[order[k]];
          const g = q.dist - r.dist;
          if (g <= 0) continue;
          if (g > 13) break;
          const dl = Math.abs(q.lane - r.lane);
          if (dl < 1.5) draft = true;
          if (dl < 0.82 && g < HORSE_LEN + 2.2) capV = Math.min(capV, q.v + Math.max(-0.5, (g - HORSE_LEN - 0.15) * 0.9));
        }
        if (wind && rem < race.info.runIn) {
          vt *= 1 + wind.all + (draft ? 0 : wind.solo) + wind.fast * clamp(zStat(r.horse.stats.speed), -2, 2.4);
          if (!draft) drain *= wind.soloDrain;
        }
        const wasBlocked = r.blockedNow;
        r.blockedNow = capV < vt - 0.25;
        if (r.blockedNow) {
          vt = Math.max(0, capV);
          if (final) { r.blocked += dt; r.stuck += dt; if (r.blocked > 1.5 && !r.blockedSaid) { r.blockedSaid = true; emit('blocked', i); } }
        } else if (wasBlocked) r.blocked = Math.max(0, r.blocked - 0.3);

        // --- 加減速 ---
        const accel = r.v < 14 ? 8 * (1 - r.v / 19) + 0.4 : final ? 0.95 : 0.7;
        if (vt > r.v) r.v = Math.min(vt, r.v + accel * dt);
        else r.v = Math.max(vt, r.v - 2.4 * dt);

        // --- スタミナ ---
        const ratio = r.v / r.base;
        const r2 = ratio * ratio;
        const use = drainK / D * r.v * dt * r2 * r2 * drain * (draft ? 0.955 : 1) / r.cap;
        r.burn += use * hurry / (1 + hurry);
        r.energy = Math.max(-0.1, r.energy - use);
        if (r.energy < 0.02 && rem < 400 && rem > 60 && !r.tiredSaid) { r.tiredSaid = true; emit('tired', i); }

        // --- 進路 ---
        if (r.ride && r.manualLane) { /* targetLane はプレイヤーが決める */ }
        else if (t >= r.thinkAt) { r.thinkAt = t + 0.4; if (r.dist > 90) think(r, rem, seg.corner); }
        if (Math.abs(r.targetLane - r.lane) > 0.01) {
          const latV = final ? 1.35 : 1;
          const step1 = clamp(r.targetLane - r.lane, -latV * dt, latV * dt);
          if (laneFree(r, r.lane + step1)) r.lane = clamp(r.lane + step1, 0, MAX_LANE);
        }

        // --- 前進（コーナー外回りの距離ロス込み） ---
        const adv = r.v * dt * (seg.corner ? cornerR / (cornerR + r.lane * LANE_CORNER_W) : 1);
        r.dist += adv;
        r.wide += r.v * dt - adv;
        if (r.ride && !r.rideSpurtSaid && D - r.dist <= FINAL_RUN) { r.rideSpurtSaid = true; emit('rideSpurt', i); }   // ムチが使えるようになった瞬間
        if (r.at600 === null && r.dist >= D - 600) { r.at600 = t - dt + (D - 600 - r.prevDist) / Math.max(1e-9, adv) * dt; r.rank600 = r.rank; }
        if (r.dist >= D) {
          r.finished = true;
          r.finishTime = t - dt + (D - r.prevDist) / Math.max(1e-9, adv) * dt;
          r.finishV = r.v;
          sim.finishCount++;
          if (sim.finishCount === n) sim.finished = true;
        }
      }
      if (!silent || sim.finishCount) sortOrder();
      if (!finishSnap && sim.finishCount) {
        const time = R[order[0]].finishTime; const f = clamp((time - (t - dt)) / dt, 0, 1);
        finishSnap = { time, winner: order[0], runners: R.map((r) => ({ idx: r.idx, dist: r.prevDist + (r.dist - r.prevDist) * f, lane: r.prevLane + (r.lane - r.prevLane) * f })) };
      }
      sim.leaderDist = Math.min(D, R[order[0]].dist);
      if (!silent) narrate();
      if (t > 400 && !sim.finished) forceFinish();
    }

    /** 安全弁：万一終わらない場合も必ず完走扱いにする */
    function forceFinish() {
      for (const r of R) {
        if (r.finished) continue;
        r.finishTime = sim.t + (D - r.dist) / 15; r.finishV = 15; r.finished = true; r.dist = D;
        if (r.at600 === null) r.at600 = r.finishTime - 40;
        sim.finishCount++;
      }
      sim.finished = true;
      sortOrder();
    }

    let segCache = 0;
    function segAt(dist) {
      if (segs[segCache] && dist >= segs[segCache].from && dist < segs[segCache].to) return segs[segCache];
      for (let i = segs.length - 1; i >= 0; i--) if (dist >= segs[i].from) { segCache = i; return segs[i]; }
      return segs[0];
    }

    /** 実況イベントの検出 */
    function narrate() {
      const a = R[order[0]]; const b = R[order[1]];
      const rem = D - a.dist;
      const once = (key, cond, fn) => { if (!flags[key] && cond) { flags[key] = true; fn(); } };
      once('settle', a.dist > 230, () => { emit('settle', a.idx, { idx2: b.idx }); leadIdx = a.idx; });
      once('order', a.dist > Math.min(D * 0.36, 620), () => emit('order', a.idx, { idx2: b.idx, list: order.slice(2, 4) }));
      const home = segs.find((s) => s.type === 'home' && s.to < D);
      if (home) once('stand', a.dist > home.from + (home.to - home.from) * 0.45 && a.dist > 60, () => emit('stand', a.idx));
      const mark = D >= 1600 ? 1000 : 600;
      once('pace', a.dist >= mark, () => {
        const x = (mark === 600 ? '前半600m' : '1000m') + '、' + speakTime(sim.t);
        emit('pace', a.idx, { pace: paceNoise > 1.004 ? 'high' : paceNoise < 0.995 ? 'slow' : 'middle', text: x });
      });
      if (lastCorner) {
        once('corner3', a.dist >= lastCorner.from + 10, () => emit('corner3', a.idx, { idx2: b.idx }));
        once('corner4', a.dist >= lastCorner.from + (lastCorner.to - lastCorner.from) * 0.62, () => emit('corner4', a.idx, { idx2: R[order[3]].idx }));
        once('straight', a.dist >= lastCorner.to, () => emit('straight', a.idx, { idx2: b.idx }));
      }
      once('spurt', rem <= 600, () => emit('spurt', a.idx));
      once('r400', rem <= 400, () => emit('r400', a.idx, { idx2: b.idx }));
      once('r200', rem <= 200, () => emit('r200', a.idx, { idx2: b.idx }));
      if (flags.settle && a.idx !== leadIdx && !a.finished) {
        const gap = a.dist - b.dist;
        if (gap > 0.5) { leadIdx = a.idx; if (sim.t - leadSaid > 2.4) { leadSaid = sim.t; emit('lead', a.idx, { idx2: b.idx }); } }
      }
      if (rem < 260 && rem > 25 && sim.t - duelSaid > 6 && a.dist - b.dist < 0.9) { duelSaid = sim.t; emit('duel', a.idx, { idx2: b.idx }); }
      if (rem < 380) for (const r of R) {
        if (!r.chargeSaid && !r.finished && r.rank <= 3 && r.rank600 >= 5) { r.chargeSaid = true; emit(r.lane < 1.5 ? 'chargeIn' : 'charge', r.idx); }
      }
      for (let i = 0; i < n; i++) {
        const r = R[order[i]];
        if (!r.finished || r.finishSaid) continue;
        r.finishSaid = true;
        if (r.rank === 1) {
          const gap = r.dist - (R[order[1]].finished ? D : R[order[1]].dist);
          const lengths = (R[order[1]].finished ? (R[order[1]].finishTime - r.finishTime) * r.finishV : gap) / HORSE_LEN;
          emit('goal', r.idx, { idx2: R[order[1]].idx, lengths, close: lengths < 0.4 });
        } else emit('finish', r.idx, { rank: r.rank });
      }
      if (sim.finished && !flags.done) { flags.done = true; emit('done', a.idx); }
    }

    /** dt: 経過秒。負値・NaN・巨大値は安全に丸める */
    function step(dt) {
      const d = Number.isFinite(dt) ? clamp(dt, 0, 0.25) : 0;
      if (sim.finished && sim.t > 400) return sim;
      acc += d;
      while (acc >= fixedDt - 1e-9) { tick(fixedDt); acc -= fixedDt; }
      if (acc < 0) acc = 0;
      sim.alpha = clamp(acc / fixedDt, 0, 1);
      return sim;
    }

    function runToEnd() {
      let guard = 0;
      while (!sim.finished && guard++ < 60000) tick(fixedDt);
      if (!sim.finished) forceFinish();
      sim.alpha = 1;
      return result();
    }

    /**
     * 騎乗操作: 'paceUp' | 'paceDown' | 'in' | 'out' | 'whip'
     * 戻り値: 成功なら 'ok' / 'skill' / 'overheat'、不発なら false または 'early'
     */
    function command(name) {
      const r = playerIdx >= 0 ? R[playerIdx] : null;
      if (!r || r.finished) return false;
      const rem = D - r.dist;
      switch (name) {
        case 'paceUp': if (r.pace >= 1) return false; r.pace++; return 'ok';
        case 'paceDown': if (r.pace <= -1) return false; r.pace--; return 'ok';
        case 'in': case 'out': {
          const from = r.manualLane ? r.targetLane : r.lane;
          const next = clamp(name === 'in' ? Math.min(from - 1, r.lane + 0.2) : Math.max(from + 1, r.lane - 0.2), 0, MAX_LANE);
          r.manualLane = true;
          r.targetLane = clamp(next, Math.max(0, r.lane - 2), Math.min(MAX_LANE, r.lane + 2));
          return 'ok';
        }
        case 'whip': {
          if (rem > FINAL_RUN) return EARLY_WHIP;
          if (sim.t < r.overheatUntil || sim.t - r.whipAt < 0.5) return false;   // 連打は0.5秒に1発まで
          r.whips++;
          r.whipAt = sim.t;
          r.heat += 26;
          if (r.heat > 100) {
            r.overheatUntil = sim.t + 2.2; r.whipUntil = -1; r.energy -= 0.018; r.heat = 45; r.overheats++;
            emit('overheat', r.idx);
            return 'overheat';
          }
          r.whipUntil = sim.t + WHIP.dur;
          r.energy -= WHIP.energy;
          if (!r.skillFired && r.horse.skill.kind === 'active') { fireSkill(r); return 'skill'; }   // 自動発動スキルはムチでは出ない
          emit('whip', r.idx, { count: r.whips });
          return 'ok';
        }
        default: return false;
      }
    }

    function result() {
      const ord = order.slice().sort((i, j) => R[i].finishTime - R[j].finishTime || i - j);
      const rows = ord.map((i, k) => {
        const r = R[i];
        const prev = k ? R[ord[k - 1]] : null;
        const lengths = prev ? (r.finishTime - prev.finishTime) * (r.finishV || 16) / HORSE_LEN : 0;
        return {
          rank: k + 1, idx: i, horse: r.horse, time: r.finishTime, last3f: r.finishTime - r.at600,
          margin: lengths, marginText: k ? formatMargin(lengths) : '', timeText: formatTime(r.finishTime),
          cornerRank: r.rank600
        };
      });
      return { complete: sim.finished, order: ord, rows, time: rows[0].time, photo: rows[1].margin < 0.4 };
    }

    return sim;
  }

  /** 1レースを最後まで計算するヘルパー */
  function simulateRace(race, opts) {
    const sim = createSim(race, opts);
    const res = sim.runToEnd();
    res.events = sim.events;
    return res;
  }

  /** 固有スキルがこのレースで発動しうるか（道悪・ダート専用スキルは条件が合わないと出ない） */
  const skillAvailable = (race, horse) => (horse.skill.id !== 'doronko' || Data.TRACKS[race.track].wet >= 0.6) && (!horse.skill.surface || horse.skill.surface === race.surface);

  /**
   * レース振り返り：シミュレーション中の記録から勝因・敗因を1行で返す。
   * ridden: プレイヤーが最後まで乗った馬なら true（仕掛け・ムチの講評を含める）
   */
  function reviewRace(sim, idx, ridden) {
    const res = sim.result(); const race = sim.race; const r = sim.runners[idx];
    const row = res.rows.find((x) => x.idx === idx); if (!row) return '';
    const f3 = res.rows.filter((x) => x.last3f < row.last3f).length + 1;
    const l3 = row.last3f.toFixed(1) + '秒'; const m = (v) => Math.max(10, Math.round(v / 10) * 10) + 'm';
    const early = ridden && r.burn > 0.004; const pos = r.rank600;
    let t;
    if (row.rank === 1) {
      if (pos >= 4 && f3 === 1) t = '残り600mの' + pos + '番手から上がり最速' + l3 + '。末脚の切れが違いました';
      else if (early) t = '残り' + m(r.pushRem) + 'からの早仕掛けを、最後まで粘り切った強い内容です';
      else if (ridden && r.whips > 0 && !r.overheats && r.energy > 0) t = '仕掛けとムチがかみ合い、脚を余さず使い切れました';
      else if (pos === 1) t = '先頭で運んで、最後まで脚が残っていました';
      else if (r.stuck > 1.5) t = '一度は進路をふさがれながら、抜け出す脚がありました';
      else t = '残り600mを' + pos + '番手の好位置で迎え、上がり' + l3 + 'でまとめました';
    } else if (r.late) t = 'スタートの出遅れが最後まで響きました';
    else if (early && r.emptyRem !== null) t = '残り' + m(r.pushRem) + 'からの早仕掛けで脚を使い、残り' + m(r.emptyRem) + 'でスタミナ切れ';
    else if (ridden && r.overheats) t = 'ムチの入れ過ぎで馬が嫌がり、伸びを欠きました';
    else if (r.stuck > 1.5) t = r.stuck > 8 ? '馬群に包まれたまま、勝負どころで長く進路が開きませんでした' : '勝負どころで前が壁になり、約' + r.stuck.toFixed(1) + '秒追い出せませんでした';
    else if (r.badGround > 4) t = '荒れた内の馬場を通り、直線で伸びを削られました';
    else if (ridden && r.pushRem === null) t = '最後まで仕掛けず、脚を余しました。残り600mからは↑で追いましょう';
    else if (ridden && !r.whips) t = 'ムチを使わず、もうひと伸びを引き出せませんでした';
    else if (r.emptyRem !== null && r.emptyRem > 40) t = '残り' + m(r.emptyRem) + 'でスタミナが尽きました';
    else if (pos >= 5 && f3 <= 2) t = '上がり' + f3 + '位の' + l3 + 'で追い込みましたが、位置取りが後ろ過ぎました';
    else if (r.wide > 14) t = 'コーナーで外を回り、約' + Math.round(r.wide) + 'm余分に走っていました';
    else if (row.rank <= 3) t = '勝ち馬と' + (row.time - res.time).toFixed(1) + '秒差。最後まで食い下がりました';
    else t = '上がりは' + f3 + '位の' + l3 + '。勝ち馬の決め手に及びませんでした';
    return race.horses[idx].name + '（' + row.rank + '着）：' + t + '。';
  }

  /* ------------------------------------------------------------------ *
   * 実況
   * ------------------------------------------------------------------ */
  const PRIORITY = {
    start: 9, goal: 10, photo: 10, straight: 8, skill: 7, lead: 6, duel: 7, r200: 7, r400: 6, charge: 6, chargeIn: 6,
    corner4: 6, corner3: 5, spurt: 5, pace: 5, settle: 5, overheat: 6, blocked: 4, tired: 4, late: 6, stand: 4, order: 4, whip: 1
  };

  /** イベント → { text, priority } または null（読み上げ不要） */
  function commentary(ev, race, rand) {
    const rnd = rand || Math.random;
    const C = Data.COMMENTARY;
    let key = ev.type; let x = ev.text || '';
    if (key === 'pace') key = 'pace' + ev.pace[0].toUpperCase() + ev.pace.slice(1);
    else if (key === 'goal') { key = ev.close ? 'close' : ev.lengths >= 3 ? 'winBig' : 'win'; x = race.name; }
    else if (key === 'order') x = ev.list.map((i) => race.horses[i].name).join('、');
    else if (key === 'whip' || key === 'rideSpurt') return null;
    let { idx, idx2, skill } = ev;
    const at = (i) => (i >= 0 && race.horses[i]) || { name: '' };
    if (key === 'lead') key = at(idx).owned ? 'leadOwned' : at(idx).legend ? 'leadLegend' : key;
    else if (key === 'duel' && ((at(idx).owned && at(idx2).tag) || (at(idx2).owned && at(idx).tag))) {
      if (!at(idx).owned) { idx = ev.idx2; idx2 = ev.idx; }
      key = 'duelRival'; skill = at(idx2).tag;
    } else if (key === 'win' || key === 'winBig') key = at(idx).legend ? 'winLegend' : race.legendIdx >= 0 ? 'winGiant' : at(idx).owned ? 'winOwned' : key;
    const list = C[key];
    if (!list) return null;
    const text = fillLine(list[Math.min(list.length - 1, Math.floor(rnd() * list.length))], { h: at(idx).name, h2: at(idx2).name, s: skill || '', x });
    return { text, priority: PRIORITY[ev.type] || 3 };
  }
  const fillLine = (line, v) => line.split('{h2}').join(v.h2 || '').split('{h}').join(v.h).split('{s}').join(v.s || '').split('{x}').join(v.x || '');

  /** 発走前の見どころ（伝説馬 → 愛馬とライバル の順に最大2つ）。なければ空配列 */
  function headlines(race, rand) {
    const rnd = rand || Math.random; const out = [];
    const line = (key, h, s, h2) => { const l = Data.COMMENTARY[key]; out.push(fillLine(l[Math.min(l.length - 1, Math.floor(rnd() * l.length))], { h: h.name, s, h2: h2 ? h2.name : '', x: race.name })); };
    const own = race.horses[race.ownedIdx]; const legend = race.horses[race.legendIdx];
    const rival = race.horses.filter((h) => h.rival).sort((a, b) => a.popularity - b.popularity)[0];
    if (legend) line('headLegend', legend, legend.epithet);
    if (own && rival) line('headDuel', own, rival.tag, rival);
    else if (rival) line('headRival', rival, rival.tag);
    else if (own) line('headOwned', own);
    return out;
  }

  const KeibaEngine = {
    HORSE_LEN, FINAL_RUN, MAX_LANE, TAKEOUT, MAX_YEN, PADDOCK_DELTA,
    createRng, randomSeed, hashSeed,
    generateRace, generateHorses, windFor, pickRivals, predictPace, rollWeather, buildSegments, segmentAt, trackPoint,
    calculateOdds, rideOdds, validatePicks, validateBet, pickKey, getOdds, payoutFor, isHit, settleTicket, settleTickets, jockeyPrize,
    createSim, simulateRace, reviewRace, skillAvailable, formatMargin, formatTime, formatYen, commentary, headlines
  };

  if (root) root.KeibaEngine = KeibaEngine;
  if (typeof module !== 'undefined' && module.exports) module.exports = KeibaEngine;
})(typeof window !== 'undefined' ? window : null);
