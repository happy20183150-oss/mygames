/* G1 ドリームダービー — 厩舎・できごと・ライバル（DOM非依存・決定論的） */
(function (root) {
  'use strict';

  const Data = (root && root.KeibaData) || (typeof require === 'function' ? require('./data.js') : null);
  if (!Data) throw new Error('KeibaData が読み込まれていません');
  /** 乱数はエンジンと共通。読み込み順（stable → engine）の都合で、使うときに参照する */
  const engine = () => (root && root.KeibaEngine) || require('./engine.js');
  const rngOf = (seed) => engine().createRng(seed);

  const LO = 48; const HI = 99; const RIVAL_MAX = 4; const GATE_MAX = 3;
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const statOf = (v) => Math.round(clamp(v, LO, HI));
  const byId = (list, id) => list.find((x) => x.id === id) || null;
  const fits = (skill, style) => !skill.styles || skill.styles.includes(style);

  /** レースごとに1回きりの行動を数えるための鍵 */
  const raceKey = (s) => s.season + ':' + s.raceIndex + ':' + s.raceSeed;

  /* ------------------------------------------------------------------ *
   * 調子・疲労
   * ------------------------------------------------------------------ */
  const condIdx = (id) => Data.CONDITIONS.findIndex((c) => c.id === id);
  /** steps > 0 で調子が上がる */
  function shiftCondition(horse, steps) {
    horse.condition = Data.CONDITIONS[clamp(condIdx(horse.condition) - steps, 0, Data.CONDITIONS.length - 1)].id;
  }
  const addFatigue = (horse, n) => { horse.fatigue = clamp(horse.fatigue + n, 0, 100); };
  const fatigueStage = (v) => Data.STABLE.fatigue.find((f) => v <= f.max) || Data.STABLE.fatigue[2];

  /* ------------------------------------------------------------------ *
   * 馬を手に入れる
   * ------------------------------------------------------------------ */
  const newRecord = () => ({ runs: 0, wins: 0, top3: 0, prize: 0 });

  function rollName(rng, used) {
    for (;;) {
      const name = rng.pick(Data.NAME_HEADS) + rng.pick(Data.NAME_TAILS);
      if (name.length <= 9 && !used.has(name)) { used.add(name); return name; }
    }
  }

  /** 使えない名前だったときだけ、別の乱数で付け直す（能力などの抽選はずらさない）。head を渡すと冠名を残す */
  function freeName(name, reserved, seed, head) {
    const used = new Set(Data.LEGENDS.map((l) => l.name).concat(reserved || []));
    if (!used.has(name)) return name;
    const rng = rngOf('rename:' + seed);
    const tail = head && rng.shuffle(Data.NAME_TAILS).find((t) => (head + t).length <= 9 && !used.has(head + t));
    return tail ? head + tail : rollName(rng, used);
  }

  function rollForm(rng, level) { return [0, 1, 2].map(() => Math.round(clamp(rng.normal(5.2 - (level - 73) * 0.35, 2.2), 1, 12))); }

  function makeHorse(rng, o) {
    const front = o.style === '逃げ' || o.style === '先行';
    const stat = (tilt) => statOf(rng.normal(o.level + tilt, 4));
    const horse = {
      name: o.name, sex: rng.chance(0.6) ? '牡' : '牝', age: 3, coat: o.coat, style: o.style, origin: o.origin,
      stats: {
        speed: stat(front ? 1.5 : 0), stamina: stat(o.style === '逃げ' ? 2 : 0),
        burst: stat(o.style === '追込' ? 4 : o.style === '差し' ? 2.5 : -2.5), guts: stat(front ? 2 : -1)
      },
      apt: o.apt, best: o.best, skill: o.skill, condition: rng.pick(['good', 'normal', 'normal']), fatigue: 10, gate: 0,
      form: rollForm(rng, o.level), record: newRecord()
    };
    if (o.nicks) horse.nicks = o.nicks;
    return horse;
  }

  /** 新馬スカウト。無料の預託馬1頭と、購入馬2頭。reserved: 使わない馬名（ライバル・殿堂馬など） */
  function scout(season, raceSeed, reserved) {
    const rng = rngOf('scout:' + season + ':' + raceSeed);
    const styles = rng.shuffle(Data.STYLE_KEYS); const used = new Set(); const skills = new Set();
    const list = [Data.STABLE.lease].concat(Data.STABLE.shelf).map((plan, i) => {
      const style = styles[i]; const dirt = rng.chance(0.25);
      const skill = rng.pick(Data.SKILLS.filter((s) => fits(s, style) && !skills.has(s.id) && (!s.surface || dirt)));
      skills.add(skill.id);
      const main = rng.pick(['A', 'A', 'B']); const sub = rng.pick(['B', 'C', 'C', 'D']);
      const horse = makeHorse(rng, {
        name: rollName(rng, used), level: plan.level, style, skill: skill.id, origin: plan.price ? 'buy' : 'lease',
        coat: rng.weighted(Data.COATS, (c) => c.weight).id, best: rng.pick(dirt ? [1800, 2000, 2200] : [1400, 1800, 2000, 2200, 2400]),
        apt: { turf: dirt ? sub : main, dirt: dirt ? main : sub, heavy: skill.id === 'doronko' ? 'A' : rng.pick(['A', 'B', 'B', 'C', 'D']) }
      });
      return { slot: i, price: plan.price, horse };
    });
    list.forEach((c, i) => {
      const others = list.filter((x) => x !== c).map((x) => x.horse.name);
      c.horse.name = freeName(c.horse.name, others.concat(reserved || []), ['scout', season, raceSeed, i].join(':'));
    });
    return list;
  }

  /** 今回選べる配合相手3頭 */
  const partners = (season, raceSeed) => rngOf('sire:' + season + ':' + raceSeed).shuffle(Data.SIRES).slice(0, 3);

  /**
   * 配合。能力の平均は血統によらず一定で、親の影響は±数ポイントの傾きだけ（世代を重ねても強くならない）。
   * 毛色・脚質・固有スキル1つ・得意距離を受け継ぐ。reserved: 使わない馬名
   */
  function breed(parent, sire, season, raceSeed, reserved) {
    const rng = rngOf(['foal', season, raceSeed, parent.name, sire.id].join(':'));
    let style = rng.chance(0.55) ? parent.style : rng.chance(0.7) ? sire.style : rng.pick(Data.STYLE_KEYS);
    let pool = [parent.skill, sire.skill].filter((id) => fits(byId(Data.SKILLS, id), style));
    if (!pool.length) { style = parent.style; pool = [parent.skill]; }
    const skill = rng.pick(pool);
    const near = (a, b) => { const i = Data.GRADES.indexOf(rng.chance(0.5) ? a : b); return Data.GRADES[clamp(i + rng.pick([-1, 0, 0, 1, 1]), 1, 4)]; };
    const head = Data.NAME_HEADS.find((h) => parent.name.startsWith(h)); const tail = rng.pick(Data.NAME_TAILS);
    const rolled = head && (head + tail).length <= 9 && head + tail !== parent.name ? head + tail : rollName(rng, new Set([parent.name]));
    const name = freeName(rolled, [parent.name].concat(reserved || []), ['foal', season, raceSeed, parent.name, sire.id].join(':'), head);
    const horse = makeHorse(rng, {
      name, level: 74, style, skill, origin: 'bred', nicks: rng.pick(Data.NICKS[sire.line]),
      coat: rng.chance(0.45) ? parent.coat : rng.chance(0.5) ? sire.coat : rng.weighted(Data.COATS, (c) => c.weight).id,
      best: clamp(Math.round((rng.chance(0.5) ? parent.best * 0.6 + sire.best * 0.4 : parent.best * 0.4 + sire.best * 0.6) / 100) * 100, 1200, 2600),
      apt: { turf: near(parent.apt.turf, sire.apt.turf), dirt: near(parent.apt.dirt, sire.apt.dirt), heavy: near(parent.apt.heavy, sire.apt.heavy) }
    });
    for (const k in horse.stats) horse.stats[k] = statOf(horse.stats[k] + sire.tilt[k] + clamp((parent.stats[k] - 78) * 0.12, -2, 2));
    return horse;
  }

  /* ------------------------------------------------------------------ *
   * 調教（1レースにつき1回）
   * ------------------------------------------------------------------ */
  const canTrain = (s) => !!s.owned && s.trainedRaceKey !== raceKey(s);

  function applyTraining(s, id) {
    const plan = byId(Data.TRAININGS, id); const h = s.owned;
    if (!plan || !h) return { ok: false, error: '調教できる馬がいません' };
    if (!canTrain(s)) return { ok: false, error: '今回の調教はもう済んでいます' };
    const rng = rngOf('train:' + raceKey(s) + ':' + id); const worn = fatigueStage(h.fatigue).id === 'worn'; const notes = [];
    s.trainedRaceKey = raceKey(s);
    for (const k of plan.gain) {                             // 疲れ切った体では身につかない
      const before = h.stats[k]; const n = rng.int(1, 3);
      h.stats[k] = statOf(before + (worn ? 1 : n));
      if (h.stats[k] > before) notes.push(byId(Data.STATS, k).name + '＋' + (h.stats[k] - before));
    }
    const from = condIdx(h.condition);
    if (id === 'slope' && rng.chance(worn ? 0.5 : 0.2)) shiftCondition(h, !worn && rng.chance(0.5) ? 1 : -1);
    if (id === 'gate') { h.gate = Math.min(GATE_MAX, h.gate + 1); shiftCondition(h, 1); notes.push('スタート安定'); }
    if (id === 'rest') { if (from > condIdx('normal')) h.condition = 'normal'; shiftCondition(h, 1); }
    addFatigue(h, plan.fatigue);
    const now = condIdx(h.condition);
    if (now !== from) notes.push('調子' + (now < from ? '上昇' : '下降'));
    if (plan.fatigue < 0) notes.push('疲労回復');
    return { ok: true, text: plan.name + '：' + (notes.join('・') || '変化なし') };
  }

  /* ------------------------------------------------------------------ *
   * 出走・レース後
   * ------------------------------------------------------------------ */
  /** 出走時の姿。疲れたまま使うと調子を落とすことがある（結果はレースごとに固定で、新聞とオッズにも出る） */
  function raceEntry(horse, key, pro) {
    const stage = fatigueStage(horse.fatigue).id; const e = JSON.parse(JSON.stringify(horse));
    e.strained = rngOf('strain:' + key).chance(stage === 'worn' ? 0.75 : stage === 'tired' ? 0.25 : 0);
    if (e.strained) shiftCondition(e, stage === 'worn' ? -2 : -1);
    e.lateRisk = [0.08, 0.055, 0.03, 0.01][horse.gate];
    e.pro = !!pro;
    return e;
  }

  /** 馬主賞金。預託馬は折半。自分で乗ったときの騎乗賞金は半額にして、二重取りを防ぐ */
  function prizes(race, rank, horse, ridden) {
    const base = rank >= 1 && rank <= 3 ? race.info.prize[rank - 1] : 0;
    return { owner: Math.floor(base * (horse.origin === 'lease' ? Data.STABLE.lease.share : 1)), jockey: ridden ? Math.floor(base * Data.STABLE.rideShare) : 0 };
  }

  /** rank: 着順（出走しなかったら 0）。interrupted: 騎乗を中断した。出走と疲れだけを残し、着順は記録しない */
  function afterRace(horse, key, rank, prize, interrupted) {
    const rng = rngOf('after:' + key); const roll = rng();
    if (!rank) { addFatigue(horse, -25); if (condIdx(horse.condition) > condIdx('normal') && roll < 0.6) shiftCondition(horse, 1); return; }
    const stage = fatigueStage(horse.fatigue).id;
    horse.record.runs++;
    if (!interrupted) {
      if (rank === 1) horse.record.wins++; if (rank <= 3) horse.record.top3++;
      horse.record.prize += prize;
      horse.form = horse.form.concat(rank).slice(-3);
    }
    addFatigue(horse, 30);
    if (roll < (stage === 'worn' ? 0.7 : stage === 'tired' ? 0.45 : 0.25)) shiftCondition(horse, -1);
    else if (roll > 0.82) shiftCondition(horse, 1);
  }

  /** 引退して殿堂へ。古い順に入れ替わり最大12頭 */
  function retire(s) {
    if (!s.owned) return null;
    const { fatigue, gate, condition, form, ...keep } = s.owned;
    const entry = Object.assign(keep, { season: s.season });
    s.hallOfFame = s.hallOfFame.concat(entry).slice(-Data.STABLE.hallMax);
    s.owned = null; s.ownedEntered = false; s.proJockeyBonus = false;
    return entry;
  }

  /* ------------------------------------------------------------------ *
   * ライバル
   * ------------------------------------------------------------------ */
  const titleRank = (r) => Data.RIVAL_TITLES[r.title].rank;

  /** 1・2着馬を記録する。愛馬と伝説馬は対象外。最大4頭で、実績の低い順・古い順に入れ替わる */
  function updateRivals(rivals, race, order) {
    let list = rivals.map((r) => Object.assign({}, r));
    order.slice(0, 2).forEach((i, k) => {
      const h = race.horses[i]; if (h.owned || h.legend) return;
      const old = list.find((r) => r.name === h.name);
      const title = k === 0 ? race.id : 'rival';
      if (old) {
        list = list.filter((r) => r !== old).concat(old);
        if (Data.RIVAL_TITLES[title].rank > titleRank(old)) old.title = title;
      } else {
        list.push({
          name: h.name, sex: h.sex, age: h.age, coat: h.coat.id, style: h.style, stats: Object.assign({}, h.stats),
          apt: { turf: h.apt.turf, dirt: h.apt.dirt, heavy: h.apt.heavy }, best: race.distance, skill: h.skill.id, form: h.form.slice(), title
        });
      }
    });
    for (const r of list) { const at = order.findIndex((i) => !race.horses[i].owned && !race.horses[i].legend && race.horses[i].name === r.name); if (at >= 0) r.form = r.form.concat(at + 1).slice(-3); }
    while (list.length > RIVAL_MAX) list.splice(list.reduce((low, r, i) => (titleRank(r) < titleRank(list[low]) ? i : low), 0), 1);
    return list;
  }

  /** 新シーズンへ。最も実績のある勝ち馬だけが「前年王者」として残る */
  function nextSeasonRivals(rivals) {
    const best = rivals.filter((r) => titleRank(r) > 1).sort((a, b) => titleRank(b) - titleRank(a))[0];
    return best ? [Object.assign({}, best, { title: 'champion', age: Math.min(9, best.age + 1) })] : [];
  }

  /* ------------------------------------------------------------------ *
   * できごと
   * ------------------------------------------------------------------ */
  /** このレースのできごとを1つ決める */
  function rollEvent(s) {
    const key = raceKey(s); const rng = rngOf('event:' + key);
    const windy = engine().windFor(Data.RACES[s.raceIndex], s.raceSeed) !== '無風';
    const own = !!s.owned && rng.chance(0.6);
    const pool = Data.EVENTS.filter((e) => !!e.own === own && (!e.windy || windy));
    return { key, id: rng.weighted(pool, (e) => (e.windy ? 4 : 1)).id, resolved: false, choiceIdx: -1, summary: '', effect: null };
  }

  /** 選択できない理由（なければ空文字）。費用を払っても最低1点は買える額を残す */
  function choiceBlock(s, choice, budget) {
    const ev = byId(Data.EVENTS, s.eventState.id);
    if (ev.own && !s.owned) return '愛馬がいません';
    if ((choice.effect.cost || 0) + Data.ECONOMY.minUnit > budget && choice.effect.cost) return '所持金が足りません';
    return '';
  }

  /** 選択を1回だけ確定させる。budget: 使える所持金（買い目に入れた分を除く） / pop: 表示中の人気（馬indexごと） */
  function resolveEvent(s, idx, race, budget, pop) {
    const st = s.eventState; const ev = st && byId(Data.EVENTS, st.id); const choice = ev && ev.choices[idx];
    if (!choice || st.key !== raceKey(s)) return { ok: false, error: 'このできごとは選べません' };
    if (st.resolved) return { ok: false, error: 'すでに選択済みです' };
    const block = choiceBlock(s, choice, budget); if (block) return { ok: false, error: block };
    const f = choice.effect; const h = s.owned;
    s.bankroll += (f.cash || 0) - (f.cost || 0);
    if (ev.own) {
      if (f.fatigue) addFatigue(h, f.fatigue);
      if (f.condition) shiftCondition(h, f.condition);
      if (f.gate) h.gate = Math.min(GATE_MAX, h.gate + f.gate);
      if (f.stat) h.stats[f.stat] = statOf(h.stats[f.stat] + 1);
      if (f.pro) s.proJockeyBonus = true;
    }
    s.eventState = Object.assign({}, st, { resolved: true, choiceIdx: idx, effect: Object.assign({}, f) });
    s.eventState.summary = eventSummary(s.eventState, race, pop);
    return { ok: true, text: s.eventState.summary };
  }

  /** 名手への依頼が今のレースで有効か。解決済みのできごとと愛馬の有無だけで決まる */
  const proBooked = (s) => !!(s.owned && s.eventState && s.eventState.resolved && s.eventState.effect && s.eventState.effect.pro);

  function eventSummary(st, race, pop) {
    const ev = st && st.resolved && byId(Data.EVENTS, st.id); if (!ev) return '';
    const c = ev.choices[st.choiceIdx];
    return c.effect.clue ? clueText(c.effect.clue, race, pop) : c.done;
  }

  const NO_CLUE = '特別な気配はつかめなかった';
  /** 実際の出走馬から求めた情報。愛馬自身は対象にしない。数値は出さない。pop: 新聞に表示中の人気（省略時は通常の人気） */
  function clueText(clue, race, pop) {
    const horses = (race && race.horses) || []; const field = horses.filter((h) => !h.owned);
    const rank = (h) => (pop ? pop[h.idx] : h.popularity);
    const tag = (h) => h.number + '番' + h.name;
    const at = (kind) => field.find((h) => h.paddock === kind);
    const grade = (h, k) => -Data.GRADES.indexOf(h.apt[k]);
    /** 該当馬がいないときは文を組み立てずに当たり障りのない答えを返す */
    const say = (h, line) => (h ? line(h) : NO_CLUE);
    const best = (lead, score, list) => say((list || field).reduce((a, b) => (!a || score(b) > score(a) ? b : a), null), (h) => lead + tag(h));
    const pair = (kind, other, lead) => say(at(kind), (h) => {
      const decoys = horses.filter((x) => !x.owned && x !== h && x.paddock !== other && x.idx !== race.spareIdx); if (!decoys.length) return NO_CLUE;
      return lead + [h, rngOf('decoy:' + race.seed + ':' + kind).pick(decoys)].sort((a, b) => a.idx - b.idx).map(tag).join('か') + 'のどちらか';
    });
    const unrest = { hot: 'の気配は抜群', tense: 'はイレ込み気味' };
    switch (clue) {
      case 'hot': return say(at('hot'), (h) => tag(h) + 'の気配は抜群だ');
      case 'hotPair': return pair('hot', 'tense', '気配抜群なのは、');
      case 'tensePair': return pair('tense', 'hot', 'イレ込んでいるのは、');
      case 'fav': return say(horses.find((x) => rank(x) === 1), (h) => '1番人気' + tag(h) + (unrest[h.paddock] || 'は普段どおり落ち着いている'));
      case 'dark': {
        if (!field.some((x) => x.paddock)) return NO_CLUE;
        const h = field.find((x) => x.paddock && rank(x) >= 5); return h ? '人気薄の' + tag(h) + unrest[h.paddock] : '人気薄に目立つ馬はいない。様子が違うのは上位人気だ';
      }
      case 'longshot': return best('人気薄で末脚が一番切れるのは', (h) => h.stats.burst, field.filter((h) => rank(h) >= 5));
      case 'heavy': return best('相手で道悪が最も得意なのは', (h) => grade(h, 'heavy') * 1000 + h.stats.guts);
      case 'rail': return race.surface === '芝' && Data.TRACKS[race.track].wet > 0.6 ? '直線の内は荒れて伸びない。外に出せる馬を狙え' : '内に傷みはない。最短距離を回った馬が得をする';
      case 'speed': return best('相手でスピードが一番なのは', (h) => h.stats.speed);
      case 'burst': return best('相手で瞬発力が一番なのは', (h) => h.stats.burst);
      default: return best('相手でスタミナが一番なのは', (h) => h.stats.stamina);
    }
  }

  /* ------------------------------------------------------------------ *
   * セーブデータの検証
   * ------------------------------------------------------------------ */
  const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

  /** 保存された馬の共通部分。1つでも不正なら null */
  function cleanBase(raw) {
    if (!isObj(raw) || !isObj(raw.stats) || !isObj(raw.apt) || typeof raw.coat !== 'string' || typeof raw.skill !== 'string') return null;
    const skill = byId(Data.SKILLS, raw.skill);
    if (typeof raw.name !== 'string' || !/^[ァ-ヶー]{2,10}$/.test(raw.name) || !['牡', '牝'].includes(raw.sex) || !isInt(raw.age, 3, 9) || !byId(Data.COATS, raw.coat)) return null;
    if (!Data.STYLE_KEYS.includes(raw.style) || !skill || !fits(skill, raw.style) || !isInt(raw.best, 1000, 3000)) return null;
    const stats = {}; const apt = {};
    for (const x of Data.STATS) { if (!isInt(raw.stats[x.id], LO, HI)) return null; stats[x.id] = raw.stats[x.id]; }
    for (const k of ['turf', 'dirt', 'heavy']) { if (!Data.GRADES.includes(raw.apt[k])) return null; apt[k] = raw.apt[k]; }
    return { name: raw.name, sex: raw.sex, age: raw.age, coat: raw.coat, style: raw.style, stats, apt, best: raw.best, skill: raw.skill };
  }
  const cleanForm = (f) => (Array.isArray(f) && f.length === 3 && f.every((x) => isInt(x, 1, 16)) ? f.slice() : null);
  const NICK_NAMES = new Set(Object.values(Data.NICKS).flat());

  /** 愛馬と殿堂馬に共通する戦績・血統 */
  function cleanOwned(raw) {
    const h = cleanBase(raw); const r = raw && raw.record;
    if (!h || !['lease', 'buy', 'bred'].includes(raw.origin) || !isObj(r) || !['runs', 'wins', 'top3', 'prize'].every((k) => isInt(r[k], 0, 1e9))) return null;
    h.origin = raw.origin; h.record = { runs: r.runs, wins: Math.min(r.wins, r.runs), top3: Math.min(r.top3, r.runs), prize: r.prize };
    if (NICK_NAMES.has(raw.nicks)) h.nicks = raw.nicks;
    return h;
  }
  function sanitizeOwned(raw) {
    const h = cleanOwned(raw); const form = h && cleanForm(raw.form);
    if (!form || !byId(Data.CONDITIONS, raw.condition) || !isInt(raw.fatigue, 0, 100) || !isInt(raw.gate, 0, GATE_MAX)) return null;
    return Object.assign(h, { condition: raw.condition, fatigue: raw.fatigue, gate: raw.gate, form });
  }
  function sanitizeHall(raw) {
    return (Array.isArray(raw) ? raw : []).slice(-Data.STABLE.hallMax).map((x) => { const h = cleanOwned(x); return h && Object.assign(h, { season: isInt(x.season, 1, 99999) ? x.season : 1 }); }).filter(Boolean);
  }
  function sanitizeRivals(raw) {
    const seen = new Set();
    return (Array.isArray(raw) ? raw : []).slice(-RIVAL_MAX).map((x) => {
      const h = cleanBase(x); const form = h && cleanForm(x.form);
      if (!form || typeof x.title !== 'string' || !Object.prototype.hasOwnProperty.call(Data.RIVAL_TITLES, x.title) || seen.has(h.name)) return null;
      seen.add(h.name); return Object.assign(h, { form, title: x.title });
    }).filter(Boolean);
  }
  /** 今のレースのできごとだけを残す。効果は保存値を信用せず、選択肢から引き直す */
  function sanitizeEvent(raw, key) {
    const ev = isObj(raw) && raw.key === key && typeof raw.id === 'string' ? byId(Data.EVENTS, raw.id) : null; if (!ev) return null;
    const done = raw.resolved === true && isInt(raw.choiceIdx, 0, ev.choices.length - 1);
    return {
      key, id: ev.id, resolved: done, choiceIdx: done ? raw.choiceIdx : -1,
      summary: done && typeof raw.summary === 'string' ? raw.summary.replace(/[<>&"'`]/g, '').slice(0, 80) : '', effect: done ? Object.assign({}, ev.choices[raw.choiceIdx].effect) : null
    };
  }

  const KeibaStable = {
    LO, HI, RIVAL_MAX, raceKey,
    scout, partners, breed, fatigueStage, canTrain, applyTraining, raceEntry, prizes, afterRace, retire,
    updateRivals, nextSeasonRivals, rollEvent, choiceBlock, resolveEvent, eventSummary, clueText, proBooked,
    sanitizeOwned, sanitizeHall, sanitizeRivals, sanitizeEvent
  };

  if (root) root.KeibaStable = KeibaStable;
  if (typeof module !== 'undefined' && module.exports) module.exports = KeibaStable;
})(typeof window !== 'undefined' ? window : null);
