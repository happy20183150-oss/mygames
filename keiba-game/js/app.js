/* G1 ドリームダービー — ゲーム進行・UI・保存 */
(function (root) {
  'use strict';

  const Data = root.KeibaData; const E = root.KeibaEngine; const A = root.KeibaAudio; const R = root.KeibaRenderer; const S = root.KeibaStable;
  const doc = root.document;
  const $ = (id) => doc.getElementById(id);
  const yen = E.formatYen;
  const KEY = 'g1-dream-derby-v1';
  const { startBankroll: START, bailout: BAILOUT, minUnit: UNIT, maxTickets: MAX_TICKETS } = Data.ECONOMY;
  const MAX = E.MAX_YEN;
  /** 金額・累計の加算は必ず上限つき */
  const add = (a, b) => Math.min(MAX, a + b);
  /** 100円単位に切り捨て */
  const floorUnit = (v) => Math.max(0, Math.floor(v / UNIT) * UNIT);

  /* ================================================================== *
   * セーブデータ
   * ================================================================== */
  const SAVE_VERSION = 2;
  const readable = (raw) => !!raw && typeof raw === 'object' && !Array.isArray(raw) && (raw.v === 1 || raw.v === SAVE_VERSION);
  const freshSeason = (start) => ({ start, staked: 0, paid: 0, prize: 0, ownerPrize: 0, hits: 0, wins: 0, bailoutAmount: 0 });

  /**
   * activeRace: 発走済みで未精算のレース。結果を決める乱数の種ごと保存し、再読み込みでのやり直しを防ぐ。
   *   gen は出走表の作り方（1: Ver 1 で発走したレース / 2: 愛馬・ライバルなどを含む）。
   *   gen 2 の出走表は owned / ownedEntered / rivals / eventState / proJockeyBonus だけで決まり、どれも精算まで変わらない
   * eventState, trainedRaceKey: レースごとの鍵つきで保存し、再読み込みでの選び直し・二重調教を防ぐ
   */
  function freshState() {
    const s = {
      v: SAVE_VERSION, rev: 0, bankroll: START, peak: START, season: 1, raceIndex: 0, raceSeed: E.randomSeed(), muted: false, seenHelp: false, activeRace: null,
      stats: { races: 0, betRaces: 0, hitRaces: 0, staked: 0, paid: 0, best: 0, bestLabel: '', rides: 0, rideWins: 0, ridePlaces: 0, prize: 0, bailouts: 0, ownerPrize: 0, ownedRuns: 0, ownedWins: 0, legendWins: 0 },
      seasonStats: freshSeason(START),
      trophies: {},
      owned: null, ownedEntered: false, hallOfFame: [], trainedRaceKey: '', proJockeyBonus: false, eventState: null, rivals: []
    };
    s.eventState = S.rollEvent(s);
    return s;
  }

  const int = (v, lo, hi, def) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? Math.floor(v) : def);

  /** 中断レースの検証。レース・乱数・騎乗馬・買い目・合計額がすべて整合するときだけ有効。gen 1 は v1 のセーブにしか存在しない */
  function sanitizeActive(a, s, rawV) {
    if (!a || typeof a !== 'object' || Array.isArray(a)) return null;
    const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
    if (a.raceIndex !== s.raceIndex || a.raceSeed !== s.raceSeed || !isInt(a.runSeed, 0, 4294967295) || !isInt(a.ride, -1, 7)) return null;
    if (rawV !== 1 && a.gen !== 2) return null;
    if (!Array.isArray(a.tickets) || a.tickets.length > MAX_TICKETS) return null;
    if (!a.tickets.every((t) => E.validateBet(t).ok)) return null;
    const tickets = a.tickets.map((t) => ({ type: t.type, picks: t.picks.slice(), stake: t.stake }));
    if (tickets.reduce((x, t) => x + t.stake, 0) !== a.staked) return null;
    return { raceIndex: a.raceIndex, raceSeed: a.raceSeed, runSeed: a.runSeed, ride: a.ride, tickets, staked: a.staked, gen: rawV === 1 ? 1 : 2 };
  }

  /** 壊れた・改ざんされたデータは項目ごとに既定値へ戻す */
  function sanitize(raw) {
    const s = freshState();
    if (!readable(raw)) return s;
    const BIG = MAX;
    s.rev = int(raw.rev, 0, BIG, 0);
    s.bankroll = int(raw.bankroll, 0, BIG, START);
    s.season = int(raw.season, 1, 99999, 1);
    s.raceIndex = int(raw.raceIndex, 0, Data.RACES.length - 1, 0);
    s.raceSeed = int(raw.raceSeed, 0, 4294967295, s.raceSeed);
    s.muted = raw.muted === true; s.seenHelp = raw.seenHelp === true;
    const st = raw.stats && typeof raw.stats === 'object' ? raw.stats : {};
    for (const k in s.stats) if (k !== 'bestLabel') s.stats[k] = int(st[k], 0, BIG, 0);
    if (typeof st.bestLabel === 'string') s.stats.bestLabel = st.bestLabel.replace(/[<>&"'`]/g, '').slice(0, 40);
    s.stats.hitRaces = Math.min(s.stats.hitRaces, s.stats.betRaces); s.stats.rideWins = Math.min(s.stats.rideWins, s.stats.rides);
    const ss = raw.seasonStats && typeof raw.seasonStats === 'object' ? raw.seasonStats : {};
    for (const k in s.seasonStats) s.seasonStats[k] = int(ss[k], 0, BIG, k === 'start' ? s.bankroll : 0);
    const tr = raw.trophies && typeof raw.trophies === 'object' ? raw.trophies : {};
    for (const r of Data.RACES) {
      const t = tr[r.id];
      if (t && typeof t === 'object') s.trophies[r.id] = { gold: int(t.gold, 0, 99999, 0), silver: int(t.silver, 0, 99999, 0) };
    }
    s.owned = S.sanitizeOwned(raw.owned); s.ownedEntered = !!s.owned && raw.ownedEntered === true;
    s.hallOfFame = S.sanitizeHall(raw.hallOfFame); s.rivals = S.sanitizeRivals(raw.rivals);
    s.trainedRaceKey = typeof raw.trainedRaceKey === 'string' && /^\d+:\d+:\d+$/.test(raw.trainedRaceKey) ? raw.trainedRaceKey : '';
    s.eventState = S.sanitizeEvent(raw.eventState, S.raceKey(s)) || S.rollEvent(s);
    s.proJockeyBonus = S.proBooked(s);                      // 保存値は信用せず、解決済みのできごとから求め直す
    s.activeRace = sanitizeActive(raw.activeRace, s, raw.v);       // 賭け金は返還しない。起動時に同じ結果で決着させる
    if (!s.activeRace && s.bankroll < UNIT) bailOut(s);
    s.peak = Math.max(int(raw.peak, 0, BIG, START), s.bankroll);
    return s;
  }
  function bailOut(s) { s.bankroll = add(s.bankroll, BAILOUT); s.stats.bailouts++; s.seasonStats.bailoutAmount = add(s.seasonStats.bailoutAmount, BAILOUT); }
  let tabStale = false;
  let needsInitSave = false;
  function storedRev() {
    try {
      const t = root.localStorage.getItem(KEY);
      if (!t) return -1;
      const raw = JSON.parse(t);
      return raw && typeof raw === 'object' && !Array.isArray(raw) ? int(raw.rev, 0, MAX, 0) : -1;
    } catch (e) { return -1; }
  }
  function markStale() {
    if (tabStale) return;
    tabStale = true;
    stopLoop(); A.hush(); stopPaddock();
    showBanner('別のタブでゲームが進行しました。最新状態にするには再読み込みしてください。');
  }
  function checkFresh() {
    if (tabStale || storedRev() > state.rev) { markStale(); return false; }
    return true;
  }
  let hasPersisted = false;
  function load() {
    try {
      const t = root.localStorage.getItem(KEY);
      if (!t) { needsInitSave = true; return freshState(); }
      hasPersisted = true;
      const raw = JSON.parse(t);
      if (!readable(raw)) { needsInitSave = true; return freshState(); }
      const s = sanitize(raw);
      if (!s.activeRace && int(raw.bankroll, 0, MAX, START) < UNIT) needsInitSave = true;
      return s;
    } catch (e) { needsInitSave = true; return freshState(); }
  }
  /** すでにセーブデータがあるか。あるのに書けないときは、画面だけ進めず操作ごと取り消す */
  function hasSavedKey() { if (hasPersisted) return true; try { return root.localStorage.getItem(KEY) !== null; } catch (e) { return false; } }
  let saveWarned = false;
  let unsaved = false;                                      // 精算結果がまだ保存できていない
  function save() {
    if (!checkFresh()) return false;
    const nextRev = Math.min(MAX, state.rev + 1);
    const v = state.activeRace && state.activeRace.gen === 1 ? 1 : SAVE_VERSION;   // v1 のレースを再開中は v1 として残す
    try {
      root.localStorage.setItem(KEY, JSON.stringify(Object.assign({}, state, { v, rev: nextRev })));
      state.rev = nextRev; unsaved = false; hasPersisted = true;
      return true;
    } catch (e) {
      if (!saveWarned) { saveWarned = true; showBanner('この環境ではセーブデータを保存できません'); }
      return false;
    }
  }

  /** 変更後の状態を保存する。書けなければ変更前（prev: JSON）へ戻して false。保存自体ができない環境ではメモリ上で続行する */
  function commit(prev, message) {
    if (save() || (!tabStale && !hasSavedKey())) return true;
    state = JSON.parse(prev);
    if (!tabStale) showBanner(message);
    return false;
  }

  /** 操作を妨げないお知らせ。ms 省略時は閉じるまで残す */
  let bannerTimer = 0;
  function showBanner(text, ms) {
    root.clearTimeout(bannerTimer);
    $('banner-text').textContent = text; $('banner').hidden = false;
    if (ms) bannerTimer = root.setTimeout(hideBanner, ms);
  }
  function hideBanner() { root.clearTimeout(bannerTimer); $('banner').hidden = true; }

  let state = load();
  let race = null;
  let phase = 'card';                                       // card → racing → result
  let renderer = null;
  let run = null;                                           // 進行中レースの一時状態
  let rafId = 0;
  let resetTimer = 0;
  const ui = { mode: 'watch', rideIdx: 0, type: 'win', picks: [], stake: 500, tickets: [], cam: 'lead', watchIdx: 0, speed: 1, marks: [] };

  /* ================================================================== *
   * 部品
   * ================================================================== */
  const num = (i, small) => {
    const b = Data.BRACKETS[i];
    return '<span class="num' + (small ? ' sm' : '') + '" style="background:' + b.bg + ';color:' + b.fg + '">' + (i + 1) + '</span>';
  };
  const picksHtml = (type, picks) => '<span class="picks">' + picks.map((p) => num(p, true)).join('<i>' + (type === 'trifecta' ? '→' : '−') + '</i>') + '</span>';
  const grade = (v) => (v >= 88 ? 'S' : v >= 80 ? 'A' : v >= 72 ? 'B' : v >= 63 ? 'C' : 'D');
  const gradeHtml = (g) => '<b class="g' + g + '">' + g + '</b>';
  const oddsText = (v) => (v === null || v === undefined ? '--' : v.toLocaleString('ja-JP', { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
  const spent = () => ui.tickets.reduce((a, t) => a + t.stake, 0);
  const available = () => state.bankroll - spent();
  /** ride>=0 なら騎乗補正オッズ。馬券画面の表示と精算で必ず同じものを使う */
  const oddsFor = (ride) => (ride >= 0 ? E.rideOdds(race, ride) : race.odds);
  const curOdds = () => oddsFor(ui.mode === 'ride' ? ui.rideIdx : -1);

  /** 馬名の横に付ける肩書き */
  const tagHtml = (h) => (h.tag ? '<span class="tag ' + (h.legend ? 'legend' : h.owned ? 'owned' : 'rival') + '">' + h.tag + '</span>' : '');
  /** 注目馬は馬名で覚える。枠番だと、愛馬の出否で別の馬に印が移ってしまう */
  const isMarked = (i) => ui.marks.includes(race.horses[i].name);
  const markHtml = (i) => (isMarked(i) ? '<span class="tag eye">👁注目</span>' : '');

  function cup(tone) {
    const c = tone === 'gold' ? ['#f6d873', '#b8860b'] : tone === 'silver' ? ['#eef2f5', '#8d99a3'] : ['#6b4a31', '#543823'];
    return '<svg viewBox="0 0 54 62" aria-hidden="true"><path d="M13 14H5c0 11 4 17 12 18M41 14h8c0 11-4 17-12 18" fill="none" stroke="' + c[1] + '" stroke-width="3.5"/>' +
      '<path d="M12 6h30c1 18-3 31-15 33C15 37 11 24 12 6z" fill="' + c[0] + '" stroke="' + c[1] + '" stroke-width="1.5"/><path d="M24 38h6v9h-6z" fill="' + c[1] + '"/>' +
      '<path d="M16 47h22v5H16zM12 52h30v7H12z" fill="' + c[1] + '"/><path d="M18 10c0 10 1 17 5 22" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="3" stroke-linecap="round"/></svg>';
  }

  /* ================================================================== *
   * 出馬表画面
   * ================================================================== */
  /** 出走表を決める材料。すべて保存済みの状態から作るので、再読み込みしても同じ出走表になる */
  function raceOptions() {
    const o = { raceIndex: state.raceIndex, seed: state.raceSeed };
    if (state.activeRace && state.activeRace.gen === 1) return o;
    const ev = state.eventState;
    return Object.assign(o, {
      v2: true, rivals: state.rivals, reserved: state.rivals.map((r) => r.name).concat(state.owned ? state.owned.name : []),
      owned: state.owned && state.ownedEntered ? S.raceEntry(state.owned, S.raceKey(state), state.proJockeyBonus) : null,
      rideStart: !!(ev && ev.resolved && ev.effect.rideStart)
    });
  }
  let fieldKey = '';                                        // 今の出走表を作った材料

  function buildField() {
    const o = raceOptions(); fieldKey = JSON.stringify(o);
    race = E.generateRace(o);
    ui.tickets = []; ui.picks = [];
    const star = race.horses[race.ownedIdx] || race.horses.find((h) => h.mark === '◎') || race.horses[0];
    ui.watchIdx = star.idx; ui.rideIdx = star.idx;
  }

  function newRace() {
    ui.type = 'win'; ui.marks = [];
    buildField();
    ui.stake = Math.min(500, floorUnit(state.bankroll));
  }

  /** 厩舎・できごとの操作後に呼ぶ。出走馬の力関係が変わったら出走表とオッズを作り直し、買い目は白紙に戻す */
  function refreshCard() {
    if (JSON.stringify(raceOptions()) !== fieldKey) {
      const had = ui.tickets.length; const keep = { rideIdx: race.horses[ui.rideIdx], watchIdx: race.horses[ui.watchIdx] };
      buildField();
      for (const k in keep) {                               // 同じ馬がいれば、騎乗馬・注目馬の選択を引き継ぐ
        const at = keep[k] ? race.horses.findIndex((h) => h.name === keep[k].name && !!h.owned === !!keep[k].owned) : -1;
        if (at >= 0) ui[k] = at;
      }
      if (had) showBanner('出走馬が変わったため、買い目を取り消しました', 5000);
      renderRaceHead(); renderEntries();
    }
    if (ui.stake > available()) ui.stake = floorUnit(available());
    renderActions(); renderSlip();
  }

  function showCard() {
    stopLoop();
    phase = 'card';
    $('view-race').hidden = true; $('view-card').hidden = false;
    doc.body.classList.remove('riding');
    renderHeader(); renderRaceHead(); renderActions(); renderEntries(); renderSlip();
    root.scrollTo(0, 0);
  }

  function renderHeader() {
    $('season').innerHTML = '<li class="season-no">第' + state.season + 'シーズン</li>' + Data.RACES.map((r, i) => {
      const cls = i < state.raceIndex ? 'done' : i === state.raceIndex ? 'now' : '';
      return '<li data-r="' + (i + 1) + '" class="' + cls + '"' + (cls === 'now' ? ' aria-current="step"' : '') + ' title="' + r.name + '">' + r.name + '</li>';
    }).join('');
    renderPurse();
    const m = $('btn-mute'); m.textContent = state.muted ? '音 OFF' : '音 ON'; m.setAttribute('aria-pressed', String(state.muted));
  }
  function renderPurse() { $('bankroll').textContent = yen(phase === 'card' ? available() : state.bankroll); }

  function renderRaceHead() {
    const w = Data.WEATHERS[race.weather]; const i = race.info; const wind = Data.WINDS[race.wind];
    const el = $('race-head'); el.style.setProperty('--race', i.accent);
    el.innerHTML = '<div class="race-name"><span class="grade">第' + (state.raceIndex + 1) + '戦</span><h2>' + i.name + '</h2></div>' +
      '<div class="race-meta"><span>' + i.month + ' ' + i.venue + '</span><span>' + i.surface + i.distance + 'm</span><span>' + w.icon + ' ' + w.name + '</span>' +
      '<span class="' + (race.track === '良' ? '' : 'wet') + '">馬場 ' + race.track + '</span>' +
      (wind.hint ? '<span class="wind">💨 ' + wind.name + '<small>' + wind.hint + '</small></span>' : '') + '</div><p class="race-tag">' + i.tagline + '</p>';
    const p = $('paper-pace'); p.dataset.pace = race.pace.id; p.innerHTML = '<b>' + race.pace.name + '</b>' + race.pace.hint;
  }

  /** 新聞の上に並ぶ3つの入口：パドック・厩舎・できごと */
  function renderActions() {
    const h = state.owned;
    $('btn-stable').innerHTML = '<b>厩舎</b><span>' + (h ? h.name + '・' + S.fatigueStage(h.fatigue).name : '愛馬を迎える') + '</span>';
    renderEventButton();
  }
  /** 情報文の「人気」は新聞の表示と必ず一致させる。v1 から再開したレースにはできごとがない */
  function renderEventButton() {
    const ev = state.eventState; const def = ev && Data.EVENTS.find((e) => e.id === ev.id);
    const b = $('btn-event'); const gone = !def || race.v2 !== true || (def.own && !state.owned && !ev.resolved);
    b.hidden = gone; if (gone) return;
    b.classList.toggle('fresh', !ev.resolved);
    b.innerHTML = '<b>' + (ev.resolved ? 'メモ' : 'できごと') + '</b><span>' + (ev.resolved ? eventText(ev) : def.title) + '</span>';
  }

  function renderEntries() {
    const turf = race.surface === '芝'; const wet = race.track === '重' || race.track === '不良';
    $('entries').innerHTML = race.horses.map((h) => {
      const st = Data.STYLES[h.style]; const c = h.condition;
      return '<tr data-i="' + h.idx + '">' +
        '<td class="c-no"><button type="button" class="pick-btn" aria-label="' + h.number + '番 ' + h.name + 'を買い目に入れる">' + num(h.idx) + '</button></td>' +
        '<td class="c-mk"><span class="mark ' + (h.mark === '◎' ? 'm0' : '') + '">' + (h.mark || '') + '</span></td>' +
        '<td class="c-name"><div class="horse"><canvas data-p="' + h.idx + '" aria-hidden="true"></canvas><div><div class="h-name">' + h.name + tagHtml(h) + '<span data-mark="' + h.idx + '">' + markHtml(h.idx) + '</span></div>' +
        '<div class="h-sub">' + h.sex + h.age + '　' + h.coat.name + '　' + h.jockey + '</div><div class="h-com">「' + h.comment + '」</div>' +
        '<div class="h-skill"><span class="sk-tag">' + Data.SKILL_KINDS[h.skill.kind].name + '</span>' + h.skill.name + '<em>　' + h.skill.desc + '</em></div></div></div></td>' +
        '<td class="c-st"><span class="style" style="background:' + st.color + '">' + h.style + '</span></td>' +
        '<td class="c-ab"><div class="stats">' + Data.STATS.map((s) => '<span title="' + s.name + ' ' + h.stats[s.id] + '">' + s.short + ' ' + gradeHtml(grade(h.stats[s.id])) + '</span>').join('') + '</div></td>' +
        '<td class="c-ap"><div class="apt"><span class="' + (turf ? 'on' : '') + '">芝 ' + gradeHtml(h.apt.turf) + '</span><span class="' + (turf ? '' : 'on') + '">ダ ' + gradeHtml(h.apt.dirt) +
        '</span><span class="on">距 ' + gradeHtml(h.apt.distance) + '</span><span class="' + (wet ? 'on' : '') + '">道 ' + gradeHtml(h.apt.heavy) + '</span></div></td>' +
        '<td class="c-cd"><div class="cond" style="color:' + c.color + '"><b>' + c.arrow + '\uFE0E</b>' + c.name + '</div></td>' +
        '<td class="c-fm"><span class="form">' + h.form.map((f) => '<i class="f' + f + '">' + f + '</i>').join('') + '</span></td>' +
        '<td class="c-od"></td></tr>';
    }).join('');
    doc.querySelectorAll('#entries canvas').forEach((c) => { if (c.clientWidth) R.drawPortrait(c, race.horses[+c.dataset.p]); });
  }

  /** 新聞のオッズ欄。騎乗モードでは補正後の値と人気に差し替える */
  function renderEntryOdds() {
    const od = curOdds(); const rank = popularity(od);
    doc.querySelectorAll('#entries tr').forEach((tr) => {
      const i = +tr.dataset.i;
      tr.querySelector('.c-od').innerHTML = '<div class="odds ' + (rank[i] === 1 ? 'fav' : '') + '">' + oddsText(od.win[i]) + '<small>' + rank[i] + '番人気</small><small>複 ' + oddsText(od.place[i]) + '</small></div>';
    });
  }
  const eventText = (ev) => (ev && ev.resolved && ev.summary ? ev.summary : S.eventSummary(ev, race));
  function popularity(od) {
    const rank = [];
    race.horses.map((h) => h.idx).sort((a, b) => od.win[a] - od.win[b] || od.prob.win[b] - od.prob.win[a] || a - b).forEach((i, k) => { rank[i] = k + 1; });
    return rank;
  }

  /* ---------------- 馬券スリップ ---------------- */
  const complete = () => { const n = Data.BET_TYPES[ui.type].picks; return ui.picks.filter((p) => Number.isInteger(p)).length === n; };

  function setType(t) {
    if (!Data.BET_TYPES[t]) return;
    const old = ui.picks.filter((p) => Number.isInteger(p));
    ui.type = t; ui.picks = old.slice(0, Data.BET_TYPES[t].picks);
    renderSlip();
  }

  /** slot は3連単の着順（0〜2）。省略時は空いている枠へ */
  function togglePick(i, slot) {
    const n = Data.BET_TYPES[ui.type].picks;
    if (n === 1) ui.picks = ui.picks[0] === i ? [] : [i];
    else if (ui.type === 'trifecta') {
      const p = [ui.picks[0], ui.picks[1], ui.picks[2]].map((x) => (Number.isInteger(x) ? x : null));
      const at = p.indexOf(i);
      if (slot === undefined) { if (at >= 0) p[at] = null; else { const e = p.indexOf(null); p[e >= 0 ? e : 2] = i; } }
      else if (at === slot) p[slot] = null;
      else { if (at >= 0) p[at] = null; p[slot] = i; }
      ui.picks = p;
    } else if (ui.picks.includes(i)) ui.picks = ui.picks.filter((p) => p !== i);
    else ui.picks = ui.picks.concat(i).slice(-n);
    A.click(); renderSlip();
  }

  /** 番号ボタンの下に出す「この馬を選んだ場合」のオッズ */
  function hintOdds(i, slot) {
    const p = ui.picks;
    if (ui.type === 'win' || ui.type === 'place') return oddsText(curOdds()[ui.type][i]);
    if (ui.type === 'trifecta') {
      const q = [0, 1, 2].map((k) => (k === slot ? i : p[k]));
      return q.every(Number.isInteger) && new Set(q).size === 3 ? oddsText(E.getOdds(curOdds(), 'trifecta', q)) : '';
    }
    if (p.length === 0) return '';
    const other = p.length === 2 ? (p.includes(i) ? p.find((x) => x !== i) : p[1]) : p[0];
    return other === i ? '' : oddsText(E.getOdds(curOdds(), ui.type, [other, i]));
  }

  function numsHtml(slot) {
    return '<div class="nums">' + race.horses.map((h) => {
      const on = slot === undefined ? ui.picks.includes(h.idx) : ui.picks[slot] === h.idx;
      return '<button type="button" data-pick="' + h.idx + '"' + (slot === undefined ? '' : ' data-slot="' + slot + '"') + ' class="' + (on ? 'on' : '') + '" aria-pressed="' + on + '" aria-label="' +
        (slot === undefined ? '' : (slot + 1) + '着 ') + h.number + '番 ' + h.name + '">' + num(h.idx) + (isMarked(h.idx) ? '<i class="eye-dot" title="注目">👁</i>' : '') + '<small>' + (hintOdds(h.idx, slot) || '&nbsp;') + '</small></button>';
    }).join('') + '</div>';
  }

  function renderSlip() {
    const def = Data.BET_TYPES[ui.type];
    const chip = $('own-chip'); chip.hidden = !state.owned;
    if (state.owned) chip.innerHTML = '<b>★' + state.owned.name + '</b>' + entrySeg();
    $('ride-badge').hidden = ui.mode !== 'ride'; renderEntryOdds(); renderEventButton();
    doc.querySelectorAll('.mode button').forEach((b) => { const on = b.dataset.mode === ui.mode; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    const rs = $('ride-setup'); rs.hidden = ui.mode !== 'ride';
    if (ui.mode === 'ride') {
      const h = race.horses[ui.rideIdx]; const pz = race.info.prize;
      rs.innerHTML = '<b>騎乗する馬を選んでください</b><div class="nums">' + race.horses.map((x) => '<button type="button" data-ride="' + x.idx + '" class="' + (x.idx === ui.rideIdx ? 'on' : '') + '" aria-pressed="' + (x.idx === ui.rideIdx) + '" aria-label="' + x.number + '番 ' + x.name + 'に騎乗">' + num(x.idx) + '<small>' + x.style + '</small></button>').join('') + '</div>' +
        '<div><b>' + h.name + '</b>　固有スキル「' + h.skill.name + '」<br>' + (E.skillAvailable(race, h) ? Data.SKILL_KINDS[h.skill.kind].ride : '今日の馬場では発動しません') + '</div><div>' + (h.owned ? '愛馬に騎乗　騎乗賞金は半額（馬主賞金とは別）' : '騎乗賞金　1着 ' + yen(pz[0]) + ' / 2着 ' + yen(pz[1]) + ' / 3着 ' + yen(pz[2])) + '</div><div>馬券なしでも騎乗できます。オッズはあなたの騎乗を織り込んで補正され、他馬の馬券は配当が控えめになります。</div>';
    }
    $('bet-tabs').innerHTML = Data.BET_KEYS.map((k) => '<button type="button" data-type="' + k + '" class="' + (k === ui.type ? 'on' : '') + '" aria-pressed="' + (k === ui.type) + '">' + Data.BET_TYPES[k].name + '</button>').join('');
    $('bet-desc').textContent = def.desc;
    $('bet-picks').innerHTML = def.ordered ? [0, 1, 2].map((s) => '<div class="slot"><span>' + (s + 1) + '着</span>' + numsHtml(s) + '</div>').join('') : numsHtml();
    doc.querySelectorAll('#entries tr').forEach((tr) => tr.classList.toggle('picked', ui.picks.includes(+tr.dataset.i)));

    const av = available();
    $('quick').innerHTML = Data.ECONOMY.quickStakes.map((q) => '<button type="button" data-stake="' + q + '"' + (q > av ? ' disabled' : '') + '>' + yen(q) + '</button>').join('') +
      '<button type="button" data-stake="all"' + (av >= UNIT ? '' : ' disabled') + '>全額</button>';
    if (doc.activeElement !== $('stake')) $('stake').value = Number.isFinite(ui.stake) ? ui.stake : '';
    renderPreview(); renderTickets(); renderPurse();
  }

  function currentBet() { return { type: ui.type, picks: ui.picks.slice(), stake: ui.stake }; }

  function renderPreview() {
    const def = Data.BET_TYPES[ui.type]; const p = $('preview');
    if (!complete()) {
      const left = def.picks - ui.picks.filter(Number.isInteger).length;
      p.innerHTML = '<span>あと' + left + '頭選んでください</span>'; $('btn-add').disabled = true; $('slip-error').textContent = ''; return;
    }
    const o = E.getOdds(curOdds(), ui.type, ui.picks); const v = E.validateBet(currentBet(), available());
    p.innerHTML = '<span>' + def.name + ' ' + picksHtml(ui.type, ui.picks) + '　' + oddsText(o) + '倍</span><strong>' + (v.ok ? yen(E.payoutFor(ui.stake, o)) : '--') + '</strong>';
    $('btn-add').disabled = !v.ok; $('slip-error').textContent = v.ok ? '' : available() < UNIT ? '賭けられる所持金が残っていません' : v.error;
  }

  function renderTickets() {
    const total = spent();
    $('tickets').innerHTML = ui.tickets.length ? ui.tickets.map((t, i) => {
      const o = E.getOdds(curOdds(), t.type, t.picks);
      return '<li><span class="t-type">' + Data.BET_TYPES[t.type].name + '</span>' + picksHtml(t.type, t.picks) + '<span class="t-pay">' + yen(t.stake) + '<small>的中で ' + yen(E.payoutFor(t.stake, o)) + '</small></span>' +
        '<button type="button" data-del="' + i + '" aria-label="この買い目を取り消す">×</button></li>';
    }).join('') : '<li class="empty">まだ買い目がありません。' + (ui.mode === 'ride' ? '馬券なしでも発走できます。' : '見るだけの発走もできます。') + '</li>';
    $('totals').innerHTML = '<span>購入合計 <b>' + yen(total) + '</b></span><span>残り <b>' + yen(available()) + '</b></span>';
    const go = ui.mode === 'ride' ? '騎乗して発走する' : '発走する';
    $('btn-go').textContent = go;
    $('dock-info').innerHTML = '残り <b>' + yen(available()) + '</b><br>' + (ui.tickets.length ? ui.tickets.length + '点 ' + yen(total) : '買い目なし') + (ui.mode === 'ride' ? '・騎乗' : '');
  }

  function addTicket() {
    if (phase !== 'card' || !checkFresh()) return;
    const bet = currentBet(); const v = E.validateBet(bet, available());
    if (!v.ok) { $('slip-error').textContent = v.error; A.error(); return; }
    const key = E.pickKey(bet.type, bet.picks);
    const same = ui.tickets.find((t) => t.type === bet.type && E.pickKey(t.type, t.picks) === key);
    if (same) same.stake += bet.stake;
    else if (ui.tickets.length >= MAX_TICKETS) { $('slip-error').textContent = '買い目は' + MAX_TICKETS + '点までです'; A.error(); return; }
    else ui.tickets.push(bet);
    if (ui.tickets.length === 1) ui.watchIdx = bet.picks[0];
    ui.picks = [];
    if (ui.stake > available()) ui.stake = floorUnit(available());
    A.stamp(); renderSlip();
  }

  /* ================================================================== *
   * レース進行
   * ================================================================== */
  const timers = { fanfare: 0, trophy: 0, cue: 0 };
  function later(key, fn, ms) { root.clearTimeout(timers[key]); timers[key] = root.setTimeout(() => { timers[key] = 0; fn(); }, ms); }
  function clearTimers() { for (const k in timers) { root.clearTimeout(timers[k]); timers[k] = 0; } $('cue').className = 'cue'; }
  function stopLoop() { if (rafId) { root.cancelAnimationFrame(rafId); rafId = 0; } clearTimers(); }

  function startRace() {
    if (phase !== 'card' || !checkFresh()) return;                           // 二重クリック・古いタブ防止
    const total = spent();
    let left = state.bankroll;
    for (const t of ui.tickets) { const v = E.validateBet(t, left); if (!v.ok) { $('slip-error').textContent = v.error; return; } left -= t.stake; }
    A.unlock();
    // 結果を決める種まで先に保存する。以後は再読み込みしても同じレースの続きになる
    const prev = JSON.stringify(state);
    state.bankroll -= total;
    state.activeRace = {
      raceIndex: state.raceIndex, raceSeed: state.raceSeed, runSeed: E.randomSeed(), ride: ui.mode === 'ride' ? ui.rideIdx : -1,
      tickets: ui.tickets.map((t) => ({ type: t.type, picks: t.picks.slice(), stake: t.stake })), staked: total, gen: 2
    };
    if (!commit(prev, '保存に失敗したため発走できませんでした')) { A.error(); return; }
    beginRace(state.activeRace);
  }

  /** 進行中レースの一時状態。オッズは発走時のモードで固定する */
  const newRun = (a, playerIdx) => ({
    sim: E.createSim(race, { seed: a.runSeed, playerIdx }), ride: a.ride, tickets: a.tickets, staked: a.staked, odds: oddsFor(a.ride), interrupted: false,
    stage: 'gate', t: 0, last: 0, cursor: 0, gateOpen: 0, slow: 0, slowOn: false, flash: 0, photo: 0, doneT: 0, envT: 0,
    line: { until: 0, priority: 0 }, queue: null, closeFinish: false, shot: false, capture: false, settled: false, outcome: null, hud: {}, heads: []
  });

  /** 前回の中断レースを決着させる。観戦は同じレースを最初から再生、騎乗は手綱放棄（無操作）の同じ乱数で確定し、リロード再挑戦を防ぐ */
  function resumeRace(a) {
    if (a.ride < 0) {
      if (a.tickets.length) ui.watchIdx = a.tickets[0].picks[0];
      showBanner('中断されたレースを再開します', 6000);
      beginRace(a); return;
    }
    phase = 'racing';
    run = newRun(a, a.ride); run.interrupted = true;
    run.sim.runToEnd(); finishRace();
  }

  function beginRace(a) {
    stopLoop();
    phase = 'racing';
    const ride = a.ride;
    ui.cam = ride >= 0 ? 'ride' : ui.cam === 'ride' ? 'lead' : ui.cam;
    if (ride >= 0) ui.speed = 1;
    $('view-card').hidden = true; $('view-race').hidden = false;
    doc.body.classList.toggle('riding', ride >= 0);
    $('ride-panel').hidden = ride < 0; $('ctl-speed').hidden = ride >= 0; $('btn-skip').hidden = ride >= 0;
    doc.querySelector('[data-cam="ride"]').disabled = ride < 0;
    renderPurse(); root.scrollTo(0, 0);
    if (doc.activeElement && doc.activeElement.blur) doc.activeElement.blur();

    if (!renderer) renderer = R.create($('canvas'));
    run = newRun(a, ride);
    if (renderer) renderer.reset(race);
    const i = race.info; const w = Data.WEATHERS[race.weather];
    $('intro').innerHTML = '<div class="i-grade">第' + (state.raceIndex + 1) + '戦　G1</div><div class="i-name">' + i.name + '</div><div class="i-meta">' + i.venue + '　' + i.surface + i.distance + 'm　' + w.name + '・' + race.track + (race.wind === '無風' ? '' : '・' + race.wind) + '</div><div class="i-skip">タップで発走</div>';
    $('intro').hidden = false; $('cue').className = 'cue';
    run.heads = E.headlines(race);
    $('ticker').textContent = ''; say(run.heads[0] || pickLine('fanfare'), 5);
    renderControls(); rideMessage('スタートを待て。道中は折り合い、残り600mからが勝負！');
    later('fanfare', () => { if (run && run.stage === 'gate' && run.t < 1) A.fanfare(); }, 120);
    rafId = root.requestAnimationFrame(loop);
  }

  const pickLine = (k) => { const l = Data.COMMENTARY[k]; return l[Math.floor(Math.random() * l.length)]; };

  function skipIntro() { if (run && run.stage === 'gate' && run.t < 4.6) { run.t = 4.6; A.stopFanfare(); } }

  function loop(now) {
    rafId = 0;
    if (!run || phase !== 'racing') return;
    const dt = run.last ? Math.max(0, Math.min(0.05, (now - run.last) / 1000)) : 1 / 60;
    run.last = now; run.t += dt;
    const sim = run.sim;
    let scale = 0;
    if (run.stage === 'gate') {
      if (run.t > 4.6 && !$('intro').hidden) { $('intro').hidden = true; say(run.heads[1] || pickLine('gateIn'), 8); }
      if (run.t > 6) { run.stage = 'run'; A.gate(); }
    }
    if (run.stage === 'run') {
      run.gateOpen = Math.min(1, run.gateOpen + dt * 7);
      scale = (run.ride >= 0 ? 1.5 : 2 * ui.speed);
      const a = sim.runners[sim.ranking[0]]; const b = sim.runners[sim.ranking[1]]; const rem = race.distance - a.dist;
      if (!run.slowOn && !run.shot && rem < 45 && rem > 0 && a.dist - b.dist < 1.1) { run.slowOn = true; run.closeFinish = true; }
      if (run.slowOn && b.finished) run.slowOn = false;
      run.slow += ((run.slowOn ? 1 : 0) - run.slow) * Math.min(1, dt * 6);
      const target = 0.55;                                // 接戦時は実時間より遅く見せる（約4〜5秒）
      scale = scale * (1 - run.slow) + target * run.slow;
      let left = dt * scale;
      while (left > 1e-6) { const s = Math.min(0.1, left); sim.step(s); left -= s; }
      handleEvents();
      if (sim.finished) {
        if (!run.outcome) { commitSettlement(); if (tabStale) return; }
        run.doneT += dt;
        const photo = sim.result().photo;
        if (photo && run.doneT > 0.5) { if (!run.photo) say(pickLine('photo'), 10); run.photo = Math.min(1, run.photo + dt * 1.5); }
        if (run.doneT > (photo ? 3 : 1.7)) { finishRace(); return; }
      }
    }
    run.flash = Math.max(0, run.flash - dt * 2.4);
    ambience(dt, scale);
    updateTicker(now);
    if (run.ride >= 0) updateRideHud();
    if (renderer) {
      const lead = sim.runners[sim.ranking[0]];
      renderer.draw({
        sim, dt, timeScale: scale, clock: lead.finished ? lead.finishTime : sim.t, camMode: ui.cam, watchIdx: ui.watchIdx, rideIdx: run.ride,
        gateOpen: run.gateOpen, slowmo: run.slow, flash: run.flash, photo: run.photo, excite: excitement(), capture: run.capture
      });
      run.capture = false;
    }
    rafId = root.requestAnimationFrame(loop);
  }

  function excitement() {
    const s = run.sim; const rem = race.distance - s.leaderDist;
    if (run.stage === 'gate') return 0.3;
    return rem < 600 ? 0.45 + 0.55 * (1 - rem / 600) : segHome() ? 0.5 : 0.16;
  }
  const segHome = () => E.segmentAt(race, Math.min(run.sim.leaderDist, race.distance)).type === 'home';

  function ambience(dt, scale) {
    run.envT -= dt;
    if (run.envT <= 0) { run.envT = 0.2; A.setCrowd(excitement()); A.setRain(race.weather === '雨'); }
    if (run.stage === 'run' && !run.sim.finished) {
      const v = run.sim.runners[run.sim.ranking[0]].v;
      if (v > 4) A.hoofbeats(Math.min(0.6, Math.max(0.2, 7.4 / (v * Math.max(0.35, Math.min(scale, 2.2))))), 0.75, Data.TRACKS[race.track].wet >= 0.6);
    }
  }

  function handleEvents() {
    const ev = run.sim.events;
    for (; run.cursor < ev.length; run.cursor++) {
      const e = ev[run.cursor]; const own = e.idx === run.ride;
      const c = E.commentary(e, race);
      if (c) say(c.text, c.priority + (own && c.priority < 8 ? 1 : 0));
      switch (e.type) {
        case 'skill': A.skill(own || (run.ride < 0 && e.idx === ui.watchIdx)); if (own) cue(e.skill + '！'); break;
        case 'overheat': if (own) { A.overheat(); rideMessage('ムチの入れ過ぎ！ 馬が嫌がっている'); } break;
        case 'rideSpurt': cue('勝負どころ！'); rideMessage(whipSkill() ? '残り600m！ ↑で仕掛けて、ムチで固有スキル発動' : '残り600m！ ↑で仕掛けて、ムチで追い出せ'); break;
        case 'straight': cue('最後の直線！'); break;
        case 'blocked': if (own) rideMessage('前が壁！ 進路を変えて抜け出せ'); break;
        case 'tired': if (own) rideMessage('脚が上がった… ゴールまで粘れ！'); break;
        case 'goal': if (e.close) run.closeFinish = true; if (e.lengths < 0.8) run.capture = true; break;
        case 'finish':
          if (e.rank === 2 && run.closeFinish && !run.shot) { run.shot = true; run.flash = 1; A.shutter(); }
          break;
        default: break;
      }
    }
  }

  function cue(text) {
    const el = $('cue'); el.className = 'cue'; el.textContent = text; void el.offsetWidth; el.classList.add('show');
    later('cue', () => { el.className = 'cue'; }, 1500);
  }

  /* ---------------- 実況テロップ ---------------- */
  function say(text, priority) {
    if (!run) return;
    const now = root.performance.now();
    if (now >= run.line.until || priority > run.line.priority) showLine(text, priority, now);
    else if (!run.queue || priority >= run.queue.priority) run.queue = { text, priority, at: now };
  }
  function showLine(text, priority, now) {
    const el = $('ticker'); el.textContent = text; el.className = priority >= 7 ? 'hot' : ''; void el.offsetWidth; el.classList.add('pop');
    run.line = { until: now + (priority >= 9 ? 1900 : 1250), priority };
  }
  function updateTicker(now) {
    if (run.queue && now >= run.line.until) { const q = run.queue; run.queue = null; if (now - q.at < 2400) showLine(q.text, q.priority, now); }
  }

  /* ---------------- 騎乗 ---------------- */
  function rideMessage(t) { $('ride-msg').textContent = t; }
  /** 次のムチで固有スキルが出るか（自動発動スキル・発動済みなら出ない） */
  const whipSkill = () => { const r = run.sim.runners[run.ride]; return r.horse.skill.kind === 'active' && !r.skillFired; };

  function command(name) {
    if (phase !== 'racing' || !run || run.ride < 0 || !checkFresh()) return;
    if (run.stage === 'gate') { skipIntro(); return; }
    const r = run.sim.runners[run.ride]; const res = run.sim.command(name);
    const b = doc.querySelector('[data-cmd="' + name + '"]');
    if (b) { b.classList.add('hit'); root.setTimeout(() => b.classList.remove('hit'), 110); }
    if (name === 'whip') {
      if (res === 'early') rideMessage('まだ早い！ ムチは残り600mから（あと' + Math.ceil(race.distance - E.FINAL_RUN - r.dist) + 'm）');
      else if (res) { A.whip(); if (res === 'ok') rideMessage(r.heat > 72 ? '熱くなってきた。ひと呼吸おこう' : 'いいぞ、伸びている！'); }
      return;
    }
    if (!res) return;
    A.click();
    if (name === 'paceUp' || name === 'paceDown') rideMessage(r.pace > 0 ? '仕掛けた！ スタミナの減りに注意' : r.pace < 0 ? '抑えて脚をためる' : '馬なりでキープ');
    else rideMessage(name === 'in' ? '内ラチへ。距離は得だが包まれやすい' : '外へ。前は開くがコーナーは距離損');
  }

  function updateRideHud() {
    const r = run.sim.runners[run.ride]; const h = run.hud; const rem = race.distance - r.dist;
    const set = (k, v, fn) => { if (h[k] !== v) { h[k] = v; fn(v); } };
    const en = Math.max(0, Math.min(1, r.energy));
    set('en', Math.round(en * 200), () => { const e = $('g-stamina'); e.style.transform = 'scaleX(' + en + ')'; e.className = en < 0.1 ? 'out' : en < 0.3 ? 'low' : ''; });
    const heat = Math.min(1, r.heat / 100); const over = run.sim.t < r.overheatUntil;
    set('heat', Math.round(heat * 100) + (over ? 'x' : ''), () => { const e = $('g-heat'); e.style.transform = 'scaleX(' + (over ? 1 : heat) + ')'; e.className = heat > 0.72 || over ? 'out' : ''; });
    set('rank', r.rank, (v) => { $('ride-rank').textContent = race.horses[run.ride].name + '　' + v + '番手'; });
    const ready = rem <= E.FINAL_RUN && !r.finished; const special = ready && whipSkill();
    set('fired', r.skillFired, (v) => { $('ride-skill').textContent = v ? '' : '「' + r.horse.skill.name + '」' + (r.horse.skill.kind === 'active' ? '最初のムチで発動' : E.skillAvailable(race, r.horse) ? '自動発動' : '今日は不発'); });
    set('skill', special ? 2 : ready ? 1 : 0, (v) => {
      const b = doc.querySelector('.pad-whip'); b.classList.toggle('ready', v > 0); b.classList.toggle('special', v === 2);
      $('whip-note').textContent = v === 2 ? 'スキル発動！' : v === 1 ? '連打は禁物' : '残り600mから';
    });
    set('pace', r.pace, (v) => { $('pace-now').textContent = v > 0 ? '仕掛ける' : v < 0 ? '抑える' : 'キープ'; });
  }

  function renderControls() {
    doc.querySelectorAll('#cams button').forEach((b) => { const on = b.dataset.cam === ui.cam; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    doc.querySelectorAll('#speeds button').forEach((b) => { const on = +b.dataset.speed === ui.speed; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    $('watch-nums').innerHTML = race.horses.map((h) => '<button type="button" data-watch="' + h.idx + '" class="' + (h.idx === ui.watchIdx ? 'on' : '') + '" aria-pressed="' + (h.idx === ui.watchIdx) + '" aria-label="' + h.number + '番 ' + h.name + '">' + num(h.idx, true) + '</button>').join('');
  }

  function skipRace() {
    if (phase !== 'racing' || !run || run.ride >= 0) return;
    run.sim.runToEnd(); run.cursor = run.sim.events.length;
    finishRace();
  }

  /* ================================================================== *
   * 精算・結果
   * ================================================================== */
  const UNSAVED = '結果の保存に失敗しました。空き容量を確認してください';
  /** ダイアログの下端に出す保存失敗のお知らせ（モーダル表示中はバナーが隠れるため） */
  const saveNote = () => '<span class="save-note" id="save-note" role="alert">' + (unsaved ? UNSAVED : '') + '</span>';
  /** 確定した着順で精算・保存を1回だけ実行（ゴール直後の演出中でもリロード再抽選させない） */
  function commitSettlement() {
    if (!run) return null;
    if (run.outcome) return run.outcome;
    const res = run.sim.result();
    let bets; let rank = 0; let prize = 0; const unlock = [];
    if (run.interrupted) {
      bets = {
        lines: run.tickets.map((t) => ({ ticket: t, hit: false, odds: E.getOdds(run.odds, t.type, t.picks), payout: 0, forfeited: true })),
        staked: run.staked, paid: 0, profit: -run.staked, hits: 0
      };
    } else {
      bets = E.settleTickets(run.tickets, res.order, run.odds);
      rank = run.ride >= 0 ? res.order.indexOf(run.ride) + 1 : 0;
      prize = rank ? E.jockeyPrize(race, rank) : 0;
    }
    // 愛馬：騎乗中断のときは出走した事実だけが残り、賞金は出ない
    const key = S.raceKey(state); const mine = race.ownedIdx; let owner = null;
    if (state.owned) {
      const ownRank = mine >= 0 ? res.order.indexOf(mine) + 1 : 0; let won = 0;
      if (ownRank && !run.interrupted) {
        const pz = S.prizes(race, ownRank, state.owned, run.ride === mine);
        won = pz.owner; if (run.ride === mine) prize = pz.jockey;
      }
      S.afterRace(state.owned, key, ownRank, won, run.interrupted);
      if (ownRank) owner = { name: state.owned.name, rank: ownRank, prize: won, lease: state.owned.origin === 'lease' };
    }
    const ownerPrize = owner ? owner.prize : 0;
    // 伝説馬に先着したか（自分が乗った馬、または愛馬）
    const at = (i) => res.order.indexOf(i);
    const beatLegend = !run.interrupted && race.legendIdx >= 0 && [run.ride, mine].some((i) => i >= 0 && at(i) < at(race.legendIdx));
    state.rivals = S.updateRivals(state.rivals, race, res.order);
    state.proJockeyBonus = false;
    const s = state.stats; const ss = state.seasonStats;

    state.activeRace = null;
    state.bankroll = add(state.bankroll, bets.paid + prize + ownerPrize);
    s.races++;
    for (const o of [s, ss]) { o.staked = add(o.staked, bets.staked); o.paid = add(o.paid, bets.paid); o.prize = add(o.prize, prize); o.ownerPrize = add(o.ownerPrize, ownerPrize); }
    if (owner) { s.ownedRuns++; if (owner.rank === 1 && !run.interrupted) s.ownedWins++; }
    if (beatLegend) s.legendWins++;
    if (bets.staked) s.betRaces++;
    if (bets.hits) { s.hitRaces++; ss.hits++; }
    let newBest = false;
    for (const l of bets.lines) if (l.payout > s.best) { s.best = l.payout; s.bestLabel = race.name + ' ' + Data.BET_TYPES[l.ticket.type].name + ' ' + oddsText(l.odds) + '倍'; newBest = true; }
    if (run.interrupted) s.rides++;
    if (rank) { s.rides++; if (rank === 1) { s.rideWins++; ss.wins++; } if (rank <= 3) s.ridePlaces++; }
    // トロフィー: 騎乗優勝=金 / 的中かつ収支プラス=銀（中断無効は対象外）
    if (!run.interrupted) {
      const tr = state.trophies[race.id] || { gold: 0, silver: 0 };
      if (rank === 1) { if (!tr.gold) unlock.push('gold'); tr.gold++; }
      if (bets.hits > 0 && bets.profit > 0) { if (!tr.silver) unlock.push('silver'); tr.silver++; }
      if (tr.gold || tr.silver) state.trophies[race.id] = tr;
    }
    let bailed = false;
    if (state.bankroll < UNIT) { bailOut(state); bailed = true; }
    state.peak = Math.max(state.peak, state.bankroll);

    const done = { index: state.raceIndex, seasonEnd: state.raceIndex === Data.RACES.length - 1 };
    // 結果表示中に閉じても次のレースから再開できるよう、先に進めて保存する
    const summary = done.seasonEnd ? Object.assign({ season: state.season, end: state.bankroll }, ss) : null;
    if (done.seasonEnd) {
      summary.retired = S.retire(state); state.rivals = S.nextSeasonRivals(state.rivals);
      state.season++; state.raceIndex = 0; state.seasonStats = freshSeason(state.bankroll);
    } else state.raceIndex++;
    state.raceSeed = E.randomSeed();
    state.eventState = S.rollEvent(state);
    if (!save() && !tabStale && hasSavedKey()) { unsaved = true; showBanner(UNSAVED); }
    run.outcome = { res, bets, rank, prize, owner, beatLegend, unlock, bailed, newBest, summary };
    return run.outcome;
  }

  function finishRace() {
    if (!run || run.settled) return;
    run.settled = true;
    const outcome = commitSettlement();
    if (!outcome || tabStale) return;
    phase = 'result';
    stopLoop(); A.hush();
    renderPurse();
    showResult(outcome);
  }

  function confetti() {
    let h = '<div class="confetti" aria-hidden="true">';
    for (let i = 0; i < 46; i++) h += '<i style="left:' + (i * 2.2 + Math.random() * 2).toFixed(1) + '%;background:' + Data.BRACKETS[(i * 5) % 8].bg + ';animation-duration:' + (1.8 + Math.random() * 2).toFixed(2) + 's;animation-delay:-' + (Math.random() * 3).toFixed(2) + 's"></i>';
    return h + '</div>';
  }

  function officialPayouts(order) {
    const [a, b, c] = order; const o = run.odds; const row = (t, p) => ({ t, p, v: E.payoutFor(100, E.getOdds(o, t, p)) });
    return [row('win', [a]), row('place', [a]), row('place', [b]), row('place', [c]), row('quinella', [a, b]), row('wide', [a, b]), row('wide', [a, c]), row('wide', [b, c]), row('trifecta', [a, b, c])];
  }

  function hitTitle(bets) {
    if (bets.profit > 0) return '的中！ おめでとうございます';
    if (bets.profit === 0) return '的中！ 収支は差し引きゼロ';
    const loss = '（収支 −' + yen(-bets.profit) + '）';
    return -bets.profit * 10 <= bets.staked ? '的中！ プラスまであと少し' + loss : '的中！' + loss;
  }

  /** 振り返る馬：騎乗馬、いなければ最も多く賭けた買い目の軸馬 */
  function reviewText() {
    if (run.interrupted) return '';
    let i = run.ride;
    if (i < 0 && run.tickets.length) i = run.tickets.reduce((a, t) => (t.stake > a.stake ? t : a)).picks[0];
    return i < 0 ? '' : E.reviewRace(run.sim, i, run.ride >= 0);
  }

  /** パドックで👁を付けた馬の答え合わせ。レース前には決して出さない */
  function paddockAnswer() {
    const seen = race.horses.filter((h) => isMarked(h.idx)); if (!race.v2 || !seen.length) return '';
    const mood = { hot: '気配抜群', tense: 'イレ込み気味' };
    return '<div class="notice review"><b>パドック答え合わせ</b>' + seen.map((h) => '👁' + h.number + '番' + h.name + '：' + (mood[h.paddock] || '普段通り')).join('、') + '</div>';
  }

  function showResult(r) {
    const { res, bets, rank, prize, owner } = r; const winner = race.horses[res.order[0]];
    const pop = popularity(run.odds); const own = run.interrupted ? -1 : run.ride;
    const ownerPrize = owner ? owner.prize : 0; const gain = bets.paid + prize + ownerPrize; const mult = bets.staked ? bets.paid / bets.staked : 0;
    const jackpot = bets.paid >= 10000 && mult >= 3 || mult >= 15; const rodeOwn = !!owner && run.ride === race.ownedIdx; const ownWin = !!owner && owner.rank === 1 && !run.interrupted; const head = bets.hits > 0 || rank === 1 || ownWin;
    let title; let sub = '勝ち馬は' + winner.number + '番 ' + winner.name + '（' + pop[winner.idx] + '番人気）、勝ち時計 ' + res.rows[0].timeText;
    if (run.interrupted) title = '騎乗中断のため無効（払戻なし）';
    else if (rank === 1) title = race.name + '制覇！ 見事な騎乗でした';
    else if (ownWin) title = '愛馬' + owner.name + '、' + race.name + '制覇！';
    else if (jackpot) title = '大的中！！ 場内騒然の一撃です';
    else if (bets.hits) title = hitTitle(bets);
    else if (rank) title = rank + '着でゴール' + (rank <= 3 ? '。賞金を獲得しました' : '。次こそ勝利を');
    else if (bets.staked) title = '残念、不的中。次のG1で取り返しましょう';
    else title = race.name + ' 確定';

    const bettedHorses = new Set(run.tickets.flatMap((t) => t.picks));
    const table = '<div class="tbl-wrap"><table class="tbl tbl-order"><thead><tr><th>着</th><th>馬番</th><th>馬名</th><th class="opt">騎手</th><th class="r">人気</th><th class="r">タイム</th><th>着差</th><th class="r">上り3F</th></tr></thead><tbody>' +
      res.rows.map((x) => '<tr class="' + (x.rank <= 3 ? 'top ' : '') + (x.idx === run.ride || bettedHorses.has(x.idx) ? 'mine' : '') + '"><td class="rk">' + x.rank + '</td><td>' + num(x.idx, true) + '</td><td>' + x.horse.name + tagHtml(x.horse) + (x.idx === own ? '<span class="you">（あなた）</span>' : '') +
        '</td><td class="opt">' + (x.idx === own ? 'あなた' : x.horse.jockey) + '</td><td class="r">' + pop[x.idx] + '</td><td class="r">' + x.timeText + '</td><td>' + (x.marginText || '') + '</td><td class="r">' + x.last3f.toFixed(1) + '</td></tr>').join('') + '</tbody></table></div>';
    const tickets = bets.lines.length ? '<table class="tbl"><thead><tr><th>券種</th><th>買い目</th><th class="r">購入</th><th class="r">オッズ</th><th class="r">払戻</th></tr></thead><tbody>' + bets.lines.map((l) =>
      '<tr class="' + (l.hit ? 'won' : 'lost') + '"><td>' + Data.BET_TYPES[l.ticket.type].name + '</td><td>' + picksHtml(l.ticket.type, l.ticket.picks) + '</td><td class="r">' + yen(l.ticket.stake) + '</td><td class="r">' + oddsText(l.odds) + '</td><td class="r">' + (l.forfeited ? '無効' : l.hit ? yen(l.payout) : 'ハズレ') + '</td></tr>').join('') +
      '</tbody><tfoot><tr class="top"><td colspan="2">合計</td><td class="r">' + yen(bets.staked) + '</td><td></td><td class="r">' + yen(bets.paid) + '</td></tr></tfoot></table>' : '<p>今回は馬券を購入していません。</p>';
    const official = '<table class="tbl"><tbody>' + officialPayouts(res.order).map((p, i, a) => '<tr><td>' + (i && a[i - 1].t === p.t ? '' : Data.BET_TYPES[p.t].name) + '</td><td>' + picksHtml(p.t, p.p) + '</td><td class="r">' + yen(p.v) + '</td></tr>').join('') + '</tbody></table>';
    const s = state.stats; const review = reviewText();
    const d = $('dlg-result');
    d.innerHTML = '<div class="dlg-head ' + (head || jackpot ? 'hit ' : '') + (jackpot ? 'jackpot' : '') + '">' + (head || jackpot ? confetti() : '') + '<h2 id="result-title">' + title + '</h2>' +
      (gain ? '<div class="big">' + (bets.paid && prize + ownerPrize ? '獲得 ' : prize + ownerPrize ? '賞金 ' : '払戻 ') + yen(gain) + '</div>' : '') + '<p>' + sub + '</p></div><div class="dlg-body">' +
      (run.interrupted ? '<div class="notice">騎乗レースを途中で中断したため、このレースの馬券（払戻なし）および騎乗賞金は無効となりました。</div>' : '') +
      (review ? '<div class="notice review"><b>レース振り返り</b>' + review + '</div>' : '') + paddockAnswer() +
      r.unlock.map((u) => '<div class="notice trophy">' + cup(u) + '<span>トロフィー獲得！ ' + race.name + '（' + (u === 'gold' ? '騎乗優勝' : '的中＆収支プラス') + '）</span></div>').join('') +
      (r.beatLegend ? '<div class="notice legend"><b>伝説に先着！</b>' + race.horses[race.legendIdx].epithet + '・' + race.horses[race.legendIdx].name + 'を負かしました（通算' + s.legendWins + '回）</div>' : '') +
      (r.newBest ? '<div class="notice">自己最高払戻を更新しました： <b>' + yen(s.best) + '</b></div>' : '') +
      (r.bailed ? '<div class="notice">所持金が底をつきました。見かねた馬主さんが <b>' + yen(BAILOUT) + '</b> を貸してくれました。返済は出世払いで。</div>' : '') +
      '<h3>着順' + (res.photo ? '（写真判定）' : '') + '</h3>' + table +
      '<div class="res-cols"><div><h3>あなたの馬券</h3>' + tickets + (rank && !rodeOwn ? '<h3>騎乗成績</h3><table class="tbl"><tbody><tr class="' + (prize ? 'won' : 'lost') + '"><td>' + race.horses[run.ride].name + '</td><td>' + rank + '着</td><td class="r">' + (prize ? '騎乗賞金 ' + yen(prize) : '賞金なし（3着まで）') + '</td></tr></tbody></table>' : '') +
      (owner ? '<h3>愛馬' + (rodeOwn ? '（あなたが騎乗）' : '') + '</h3><table class="tbl"><tbody><tr class="' + (ownerPrize ? 'won' : 'lost') + '"><td>' + owner.name + '</td><td>' + (run.interrupted ? '中断' : owner.rank + '着') + '</td><td class="r">' + (ownerPrize ? '馬主賞金 ' + yen(ownerPrize) + (owner.lease ? '（折半）' : '') + (rodeOwn ? '<br>騎乗賞金 ' + yen(prize) : '') : run.interrupted ? '中断のため賞金なし' : '賞金なし（3着まで）') + '</td></tr></tbody></table>' : '') + '</div>' +
      '<div><h3>払戻金（100円あたり）</h3>' + official + '</div></div>' +
      '<h3>通算成績</h3>' + kpis() + '</div>' +
      '<div class="dlg-foot"><span>所持金 <b>' + yen(state.bankroll) + '</b></span>' + saveNote() + '<button type="button" class="btn btn-go" id="btn-next">' + (r.summary ? 'シーズン総括へ' : '次のG1へ') + '</button></div>';
    $('btn-next').onclick = () => { $('btn-next').disabled = true; if (r.summary) showSeason(r.summary); else nextRace(); };
    openDialog(d, 'btn-next'); d.scrollTop = 0;
    if (run.interrupted) return;                            // 起動直後はユーザー操作前なので音を鳴らさない
    A.unlock();
    if (jackpot || rank === 1 || ownWin) A.bigWin(); else if (bets.hits || prize || ownerPrize) A.payout(); else if (bets.staked || rank) A.lose();
    if (r.unlock.length) later('trophy', () => A.trophy(), 2300);
  }

  function showSeason(m) {
    clearTimers();
    const d = $('dlg-result'); const lent = m.bailoutAmount; const p = m.end - m.start - lent;   // 借入は利益に含めない
    d.innerHTML = '<div class="dlg-head hit">' + confetti() + '<h2 id="result-title">第' + m.season + 'シーズン 全6戦終了</h2><div class="big">' + (p > 0 ? '+' : p < 0 ? '−' : '±') + yen(Math.abs(p)) + '</div><p>' +
      (p >= 50000 ? '専門紙が取材に来るレベルの大勝です。' : p > 0 ? 'プラス収支でフィニッシュ。胸を張れる一年でした。' : p === 0 ? '増えも減りもせず。それもまた競馬。' : '来季こそリベンジ。馬は待っていてくれます。') + (lent ? '<br>（借入 ' + yen(lent) + ' を除いた実質収支）' : '') + '</p></div>' +
      '<div class="dlg-body"><h3>シーズン成績</h3><div class="kpis"><div><span>開幕時の所持金</span><b>' + yen(m.start) + '</b></div><div><span>現在の所持金</span><b>' + yen(m.end) + '</b></div><div><span>馬券回収率</span><b>' + rate(m.paid, m.staked) + '</b></div><div><span>的中レース</span><b>' + m.hits + ' / 6</b></div>' +
      '<div><span>馬券購入額</span><b>' + yen(m.staked) + '</b></div><div><span>払戻額</span><b>' + yen(m.paid) + '</b></div><div><span>騎乗賞金（' + m.wins + '勝）</span><b>' + yen(m.prize) + '</b></div><div><span>馬主賞金</span><b>' + yen(m.ownerPrize) + '</b></div></div>' +
      (m.retired ? '<div class="notice"><b>' + m.retired.name + ' 引退</b>　' + recordText(m.retired.record) + '。殿堂入りし、来季から配合に使えます</div>' : '') + (lent ? '<div class="notice">今シーズンの借入： <b>' + yen(lent) + '</b>（現在の所持金に含まれますが、収支には数えていません）</div>' : '') + '<h3>G1トロフィー棚</h3>' + shelf() + '</div>' +
      '<div class="dlg-foot">' + saveNote() + '<button type="button" class="btn btn-go" id="btn-next">第' + state.season + 'シーズン開幕</button></div>';
    d.scrollTop = 0; $('btn-next').onclick = () => { $('btn-next').disabled = true; nextRace(); }; $('btn-next').focus();
    A.trophy();
  }

  function nextRace() {
    if (phase !== 'result' || !checkFresh()) return;
    if (unsaved) {                                          // 保存できるまで次へ進めない（進めても発走できず、再読み込みで結果が消える）
      if (!save() && (tabStale || hasSavedKey())) { if (!tabStale) showBanner(UNSAVED); $('save-note').textContent = UNSAVED; $('btn-next').disabled = false; return; }
      unsaved = false; hideBanner();
    }
    closeDialog($('dlg-result')); run = null;
    newRace(); showCard();
  }

  /* ================================================================== *
   * 成績・遊び方
   * ================================================================== */
  const rate = (paid, staked) => (staked > 0 ? (paid / staked * 100).toFixed(1) + '%' : '—');
  function kpis() {
    const s = state.stats;
    return '<div class="kpis"><div><span>通算回収率</span><b>' + rate(s.paid, s.staked) + '</b></div><div><span>最高払戻</span><b>' + yen(s.best) + '</b></div>' +
      '<div><span>的中 / 購入レース</span><b>' + s.hitRaces + ' / ' + s.betRaces + '</b></div><div><span>騎乗成績</span><b>' + s.rides + '戦' + s.rideWins + '勝</b></div></div>';
  }
  function shelf() {
    return '<div class="shelf">' + Data.RACES.map((r) => {
      const t = state.trophies[r.id]; const tone = t && t.gold ? 'gold' : t && t.silver ? 'silver' : 'none';
      return '<div class="' + (tone === 'none' ? 'none' : '') + '">' + cup(tone) + r.name + '<small>' + (t ? '騎乗' + t.gold + '勝・プラス的中' + t.silver + '回' : '未獲得') + '</small></div>';
    }).join('') + '</div>';
  }

  function showStats() {
    if (phase === 'racing') return;
    const s = state.stats; const title = Data.TITLES.filter((t) => state.peak >= t.min).pop().name;
    const d = $('dlg-info');
    d.innerHTML = '<div class="dlg-head"><h2 id="info-title">通算成績</h2><p>称号「' + title + '」　最高所持金 ' + yen(state.peak) + '</p></div><div class="dlg-body">' + kpis() +
      '<div class="kpis" style="margin-top:8px"><div><span>観戦・騎乗レース</span><b>' + s.races + '</b></div><div><span>騎乗で3着以内</span><b>' + s.ridePlaces + '回</b></div><div><span>騎乗賞金</span><b>' + yen(s.prize) + '</b></div><div><span>借りた回数</span><b>' + s.bailouts + '回</b></div>' +
      '<div><span>愛馬の成績</span><b>' + s.ownedRuns + '戦' + s.ownedWins + '勝</b></div><div><span>馬主賞金</span><b>' + yen(s.ownerPrize) + '</b></div><div><span>殿堂入り</span><b>' + state.hallOfFame.length + '頭</b></div><div><span>伝説に先着</span><b>' + s.legendWins + '回</b></div></div>' +
      (s.bestLabel ? '<p class="notice">最高払戻のレース： ' + s.bestLabel + '</p>' : '') +
      '<h3>G1トロフィー棚</h3>' + shelf() + '<p style="margin:8px 0">金は騎乗優勝、銀は馬券が的中して、そのレースの収支がプラスになると獲得できます。</p></div>' +
      '<div class="dlg-foot"><button type="button" class="btn btn-danger" id="btn-reset" style="margin-right:auto">データを初期化</button><button type="button" class="btn btn-sub" id="btn-close">閉じる</button></div>';
    $('btn-close').onclick = () => closeDialog(d);
    $('btn-reset').onclick = () => {
      const b = $('btn-reset'); root.clearTimeout(resetTimer);
      if (!b.classList.contains('armed')) {
        b.classList.add('armed'); b.textContent = '本当に消す（もう一度押す）';
        resetTimer = root.setTimeout(() => { b.classList.remove('armed'); b.textContent = 'データを初期化'; }, 4000);
        return;
      }
      closeDialog(d); resetAll();
    };
    openDialog(d, 'btn-close');
  }

  function resetAll() {
    if (!checkFresh()) return;
    const prev = JSON.stringify(state); const { muted, rev } = state;
    state = freshState(); state.rev = rev; state.muted = muted; state.seenHelp = true;   // rev を戻すと自分の保存データに「古い」と判定される
    if (!commit(prev, '保存に失敗したため初期化できませんでした')) { A.error(); return; }
    unsaved = false; stopLoop(); A.hush(); run = null;
    closeDialog($('dlg-result'));
    newRace(); showCard();
  }

  function showHelp() {
    if (phase === 'racing') return;
    const d = $('dlg-info');
    d.innerHTML = '<div class="dlg-head"><h2 id="info-title">ようこそ、G1 ドリームダービーへ</h2><p>元手は' + yen(START) + '。春の高松宮記念から暮れの有馬記念まで、6つのG1を戦い抜こう。</p></div><div class="dlg-body"><ul class="howto">' +
      '<li><b>1. 新聞で勝ち馬を読む</b>印・調子・適性・近走・展開予想がヒント。雨の日は「道悪」適性がものを言います。</li>' +
      '<li><b>2. 馬券を買う</b>単勝から3連単まで5種類。何点でも組み合わせられます（最大' + MAX_TICKETS + '点）。</li>' +
      '<li><b>3. 観戦するか、自分で乗るか</b>「ジョッキー騎乗」なら好きな馬の手綱を取れます。3着以内で騎乗賞金を獲得。</li>' +
      '<li><b>騎乗の操作</b><kbd>↑</kbd> 仕掛ける　<kbd>↓</kbd> 抑える　<kbd>←</kbd> 内へ　<kbd>→</kbd> 外へ　<kbd>Space</kbd> ムチ<br>道中は脚をため、残り600mあたりで仕掛けるのが基本。早仕掛けは最後の200mで失速し、ムチもスタミナを使うので打ちどころが肝心です。「勝負」スキルは最初のムチで、「自動」スキルは条件を満たすと発動します。画面のボタンでも操作できます。</li>' +
      '<li><b>コース取り</b>コーナーは内ほど距離が短い一方、包まれると抜け出せません。重・不良の芝は内が荒れて伸びにくくなります。</li>' +
      '<li><b>パドックで見抜く</b>毎レース、気配抜群の馬とイレ込んだ馬が1頭ずついます。新聞にもオッズにも出ない、あなたの目だけの情報です。</li>' +
      '<li><b>愛馬と一年を戦う</b>「厩舎」で1頭を迎え、1レース1回の調教で育てます。疲れたら休ませて、得意な距離のG1に合わせましょう。</li>' +
      '<li><b>所持金が尽きても大丈夫</b>' + yen(BAILOUT) + 'を借りて再挑戦できます。</li></ul></div>' +
      '<div class="dlg-foot"><button type="button" class="btn btn-go" id="btn-close">出馬表を見る</button></div>';
    $('btn-close').onclick = () => closeDialog(d);
    openDialog(d, 'btn-close');
    if (!state.seenHelp) { state.seenHelp = true; save(); }
  }

  const recordText = (r) => r.runs + '戦' + r.wins + '勝・馬主賞金 ' + yen(r.prize);

  /* ================================================================== *
   * 厩舎
   * ================================================================== */
  let stableNote = ''; let retireArmed = false; let parentIdx = 0;

  /** 状態を変える操作の共通処理：古いタブを弾き、成功したら必ず保存してから画面へ反映する */
  function mutate(fn) {
    if (phase !== 'card') return false;
    if (!checkFresh()) { stableNote = '別のタブで進行しました。再読み込みしてください'; return false; }
    const prev = JSON.stringify(state);
    const r = fn(); if (!r.ok) { A.error(); stableNote = r.error || ''; return false; }
    const failed = '保存に失敗したため操作を取り消しました';
    if (!commit(prev, failed)) { A.error(); stableNote = tabStale ? '別のタブで進行しました。再読み込みしてください' : failed; return false; }
    A.stamp(); stableNote = r.text || ''; refreshCard();
    return true;
  }
  /** 支払い可能か。買い目に入れた分は使えず、払ったあとも馬券1点分は残す */
  const canPay = (price) => price === 0 || available() - price >= UNIT;
  function adopt(horse, price, text) {
    if (state.owned) return { ok: false, error: '所有できるのは1頭だけです' };
    if (!canPay(price)) return { ok: false, error: '所持金が足りません' };
    state.bankroll -= price; state.owned = horse; state.ownedEntered = true;
    state.proJockeyBonus = S.proBooked(state);              // 再読み込み時の復元と同じ決め方にそろえる
    return { ok: true, text };
  }

  /** 新しく迎える馬に使わない名前。同名だとライバルや殿堂馬と戦績が混ざる */
  const reservedNames = () => state.rivals.concat(state.hallOfFame, Data.LEGENDS, state.owned || []).map((h) => h.name);
  const scoutList = () => S.scout(state.season, state.raceSeed, reservedNames());
  const buyHorse = (slot) => mutate(() => {
    const c = scoutList()[slot];
    return c ? adopt(c.horse, c.price, c.horse.name + 'が厩舎にやってきました') : { ok: false };
  });
  const breedHorse = (hallIdx, sireId) => mutate(() => {
    const parent = state.hallOfFame[hallIdx]; const sire = S.partners(state.season, state.raceSeed).find((x) => x.id === sireId);
    if (!parent || !sire) return { ok: false, error: '配合相手を選んでください' };
    const foal = S.breed(parent, sire, state.season, state.raceSeed, reservedNames());
    return adopt(foal, Data.STABLE.breedPrice, '「' + foal.nicks + '」' + foal.name + 'が誕生しました');
  });
  const trainHorse = (id) => mutate(() => S.applyTraining(state, id));
  const setEntered = (on) => mutate(() => {
    if (!state.owned || state.ownedEntered === on) return { ok: false };
    state.ownedEntered = on; return { ok: true };
  });
  const retireHorse = () => mutate(() => {
    if (!state.owned || state.owned.record.runs < 1) return { ok: false, error: 'G1に1度出走すると引退できます' };
    const h = S.retire(state); return { ok: true, text: h.name + 'が引退し、殿堂に入りました' };
  });
  const chooseEvent = (i) => mutate(() => S.resolveEvent(state, i, race, available(), popularity(curOdds())));

  const entrySeg = () => '<div class="seg" role="group" aria-label="愛馬の出否">' + [['出走', true], ['休養', false]].map(([t, on]) =>
    '<button type="button" data-enter="' + on + '" class="' + (state.ownedEntered === on ? 'on' : '') + '" aria-pressed="' + (state.ownedEntered === on) + '">' + t + '</button>').join('') + '</div>';

  /** 馬の紹介（スカウト・愛馬で共通）。能力は新聞と同じ S〜D 表記 */
  function horseCard(h, extra) {
    const skill = Data.SKILLS.find((k) => k.id === h.skill); const st = Data.STYLES[h.style];
    return '<div class="hc"><canvas data-coat="' + h.coat + '" aria-hidden="true"></canvas><div class="hc-main"><div class="h-name">' + h.name + '</div>' +
      '<div class="h-sub">' + h.sex + h.age + '　' + Data.COATS.find((c) => c.id === h.coat).name + (h.nicks ? '　' + h.nicks : '') + '</div>' +
      '<div class="hc-line"><span class="style" style="background:' + st.color + '">' + h.style + '</span>' + Data.STATS.map((x) => '<span>' + x.short + ' ' + gradeHtml(grade(h.stats[x.id])) + '</span>').join('') + '</div>' +
      '<div class="hc-line"><span>芝 ' + gradeHtml(h.apt.turf) + '</span><span>ダ ' + gradeHtml(h.apt.dirt) + '</span><span>道 ' + gradeHtml(h.apt.heavy) + '</span><span>得意 ' + h.best + 'm前後</span></div>' +
      '<div class="h-skill">' + skill.name + '<em>　' + skill.desc + '</em></div></div>' + (extra || '') + '</div>';
  }

  function stableHtml() {
    const h = state.owned; const info = race.info;
    if (!h) {
      const hall = state.hallOfFame; const price = Data.STABLE.breedPrice; const par = Math.min(parentIdx, hall.length - 1);
      return '<h3>新馬スカウト</h3><p class="lead">1頭を選び、有馬記念まで戦います。顔ぶれはレースごとに替わります。</p>' + scoutList().map((c) =>
        horseCard(c.horse, '<button type="button" class="btn btn-go" data-buy="' + c.slot + '"' + (canPay(c.price) ? '' : ' disabled') + '>' + (c.price ? yen(c.price) + 'で購入' : '無料で預かる<small>賞金は折半</small>') + '</button>')).join('') +
        (hall.length ? '<h3>配合（' + yen(price) + '）</h3><div class="chips" role="group" aria-label="親にする引退馬">' + hall.map((x, i) => '<button type="button" data-parent="' + i + '" class="' + (i === par ? 'on' : '') + '" aria-pressed="' + (i === par) + '">' + x.name + '</button>').join('') + '</div>' +
          '<div class="options">' + S.partners(state.season, state.raceSeed).map((x) => '<button type="button" data-sire="' + x.id + '"' + (canPay(price) ? '' : ' disabled') + '><b>' + x.name + '</b><span>' + x.style + '・' + x.blurb + '</span></button>').join('') + '</div>' : '');
    }
    const c = Data.CONDITIONS.find((x) => x.id === h.condition); const f = S.fatigueStage(h.fatigue); const own = race.horses[race.ownedIdx];
    const dist = Data.distanceGrade(h.best, info.distance); const surf = h.apt[info.surface === '芝' ? 'turf' : 'dirt']; const free = S.canTrain(state);
    return horseCard(h) + '<div class="hc-state"><span>調子 <b style="color:' + c.color + '">' + c.name + '</b></span><span>体調 <b class="f-' + f.id + '">' + f.name + '</b></span><span>' + recordText(h.record) + '</span></div>' +
      '<h3>' + info.name + '</h3><div class="enter"><span>' + info.surface + ' ' + gradeHtml(surf) + '　' + info.distance + 'm ' + gradeHtml(dist) + (own && own.condition.id !== h.condition ? '　<b class="f-worn">疲れで調子落ち</b>' : '') + '</span>' + entrySeg() + '</div>' +
      '<h3>調教' + (free ? '（1レースに1回）' : '') + '</h3>' + (free ? '<div class="options">' + Data.TRAININGS.map((t) => '<button type="button" data-train="' + t.id + '"><b>' + t.name + '</b><span>' + t.desc + '</span></button>').join('') + '</div>' : '<p class="lead">今回の調教は終わりました。続きは次のG1で。</p>') +
      '<p class="retire"><button type="button" class="btn btn-danger' + (retireArmed ? ' armed' : '') + '" data-retire="1"' + (h.record.runs ? '' : ' disabled') + '>' + (retireArmed ? '本当に引退させる' : '引退させる') + '</button><span>' + (h.record.runs ? '殿堂に入り、配合の親になります' : 'G1に1度出走すると引退できます') + '</span></p>';
  }

  function renderStable() {
    const d = $('dlg-stable'); const top = d.scrollTop;
    d.innerHTML = '<div class="dlg-head"><h2 id="stable-title">厩舎</h2><p>' + (stableNote || (state.owned ? '疲れと適性を見て、勝負のG1に合わせよう' : 'あなたの夢を乗せる1頭を')) + '</p></div><div class="dlg-body">' + stableHtml() +
      (state.hallOfFame.length ? '<h3>殿堂</h3><ul class="hall">' + state.hallOfFame.map((x) => '<li><b>' + x.name + '</b><span>第' + x.season + 'シーズン　' + recordText(x.record) + '</span></li>').reverse().join('') + '</ul>' : '') +
      '</div><div class="dlg-foot"><span>所持金 <b>' + yen(available()) + '</b></span><button type="button" class="btn btn-sub" data-close="1" id="stable-close">出馬表へ</button></div>';
    d.querySelectorAll('canvas[data-coat]').forEach((c) => R.drawPortrait(c, { coat: Data.COATS.find((x) => x.id === c.dataset.coat), bracket: 1, number: '★' }));
    d.scrollTop = top;
  }

  function openStable() {
    if (phase !== 'card') return;
    stableNote = ''; retireArmed = false; parentIdx = state.hallOfFame.length - 1;
    renderStable(); openDialog($('dlg-stable'), 'stable-close'); $('dlg-stable').scrollTop = 0;
  }

  function onStableClick(e) {
    const b = e.target.closest('button'); if (!b) { if (e.target === $('dlg-stable')) closeDialog($('dlg-stable')); return; }
    const d = b.dataset; const armed = retireArmed; retireArmed = false;
    if (d.close) { closeDialog($('dlg-stable')); return; }
    if (d.parent !== undefined) { parentIdx = +d.parent; A.click(); }
    else if (d.buy !== undefined) buyHorse(+d.buy);
    else if (d.sire) breedHorse(Math.min(parentIdx, state.hallOfFame.length - 1), d.sire);
    else if (d.train) trainHorse(d.train);
    else if (d.enter) setEntered(d.enter === 'true');
    else if (d.retire) { if (armed) retireHorse(); else { retireArmed = true; stableNote = ''; } }
    else return;
    renderStable(); if (d.buy !== undefined || d.sire) $('dlg-stable').scrollTop = 0;
    const same = Object.keys(d)[0]; const next = $('dlg-stable').querySelector('[data-' + same + '="' + d[same] + '"]') || $('stable-close');
    next.focus({ preventScroll: true });
  }

  /* ================================================================== *
   * できごと
   * ================================================================== */
  function showEvent() {
    if (phase !== 'card' || !state.eventState || race.v2 !== true) return;
    const st = state.eventState; const ev = Data.EVENTS.find((x) => x.id === st.id); const d = $('dlg-info');
    const fill = (t) => t.split('{h}').join(state.owned ? state.owned.name : '愛馬');
    d.innerHTML = '<div class="dlg-head"><h2 id="info-title">' + ev.title + '</h2></div><div class="dlg-body event"><p>' + fill(ev.text) + '</p>' + (st.resolved
      ? '<div class="notice"><b>' + ev.choices[st.choiceIdx].label + '</b><br>' + eventText(st) + restNote(ev.choices[st.choiceIdx].effect) + '</div>'
      : '<div class="options">' + ev.choices.map((c, i) => { const no = S.choiceBlock(state, c, available()); return '<button type="button" data-choice="' + i + '"' + (no ? ' disabled' : '') + '><b>' + c.label + (c.effect.cost ? '（' + yen(c.effect.cost) + '）' : '') + '</b><span>' + (no || hintOf(c.effect) + restNote(c.effect)) + '</span></button>'; }).join('') + '</div>') +
      '</div><div class="dlg-foot"><button type="button" class="btn btn-sub" id="btn-close">' + (st.resolved ? '閉じる' : 'あとで決める') + '</button></div>';
    $('btn-close').onclick = () => closeDialog(d);
    d.querySelectorAll('[data-choice]').forEach((b) => { b.onclick = () => { if (chooseEvent(+b.dataset.choice)) showEvent(); else closeDialog(d); }; });
    openDialog(d, 'btn-close');
  }
  /** 名手への依頼は、愛馬が出走しないと無駄になる */
  const restNote = (f) => (f.pro && state.owned && !state.ownedEntered ? '<small class="rest-note">※現在休養中。出走させると有効</small>' : '');
  /** 選ぶ前に見せる、得るもの・失うものの短い目安 */
  function hintOf(f) {
    const t = [];
    if (f.clue) t.push({ hot: '好気配の1頭がわかる', hotPair: '好気配を2頭に絞れる', tensePair: 'イレ込みを2頭に絞れる' }[f.clue] || '確かな情報が1つ');
    if (f.cash) t.push('謝礼 ' + yen(f.cash));
    if (f.condition) t.push('調子アップ');
    if (f.gate || f.rideStart) t.push('出遅れ防止');
    if (f.stat) t.push(Data.STATS.find((x) => x.id === f.stat).name + 'アップ');
    if (f.pro) t.push('名手が騎乗（自分で乗ると無効）');
    if (f.fatigue) t.push(f.fatigue > 0 ? '少し疲れる' : '疲れが抜ける');
    return t.join('・');
  }

  /* ================================================================== *
   * パドック
   * ================================================================== */
  let paddock = null;
  function toggleMark(i) {
    if (phase !== 'card' || !race.horses[i]) return;
    const { name } = race.horses[i];
    ui.marks = isMarked(i) ? ui.marks.filter((x) => x !== name) : ui.marks.concat(name);
    if (isMarked(i)) ui.watchIdx = i;
    A.click(); renderMarks();
  }
  function renderMarks() {
    if (paddock) paddock.mark(race.horses.map((h) => h.idx).filter(isMarked));
    doc.querySelectorAll('#paddock-nums button').forEach((b) => { const on = isMarked(+b.dataset.mk); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    doc.querySelectorAll('#entries [data-mark]').forEach((x) => { x.innerHTML = markHtml(+x.dataset.mark); });
    renderSlip();
  }
  /** 映像を見られない人へ、見た目と同じ手がかりを言葉で伝える（答えそのものは言わない） */
  const PADDOCK_CUES = { hot: '深くゆったりした歩き、毛づやが光る', tense: '小刻みな歩き、首を振って汗をかいている' };
  function openPaddock() {
    if (phase !== 'card') return;
    stopPaddock();
    $('paddock-nums').innerHTML = race.horses.map((h) => '<button type="button" data-mk="' + h.idx + '" aria-label="' + h.number + '番 ' + h.name + '。' + (PADDOCK_CUES[h.paddock] || '一定の歩調、目立った様子はない') + '。注目馬にする">' + num(h.idx) + '<small>' + h.name + '</small></button>').join('');
    openDialog($('dlg-paddock'), 'paddock-close');
    paddock = R.createPaddock($('paddock-canvas'), { onPick: toggleMark });
    if (paddock) paddock.start(race);
    renderMarks();
  }
  function stopPaddock() { if (paddock) { paddock.destroy(); paddock = null; } }
  function closePaddock() { stopPaddock(); closeDialog($('dlg-paddock')); }

  function openDialog(d, focusId) {
    if (!d.open) { if (d.showModal) d.showModal(); else d.setAttribute('open', ''); }
    const f = $(focusId); if (f) f.focus({ preventScroll: true });
  }
  function closeDialog(d) { if (!d.open) return; if (d.close) d.close(); else d.removeAttribute('open'); }

  /* ================================================================== *
   * 入力
   * ================================================================== */
  const KEYS = { ArrowUp: 'paceUp', ArrowDown: 'paceDown', ArrowLeft: 'in', ArrowRight: 'out', ' ': 'whip', Spacebar: 'whip' };

  function bind() {
    const unlock = () => A.unlock();
    ['pointerdown', 'keydown', 'touchend'].forEach((t) => doc.addEventListener(t, unlock, { passive: true }));

    doc.addEventListener('keydown', (e) => {
      if (phase !== 'racing' || !run || doc.querySelector('dialog[open]')) return;
      const c = KEYS[e.key]; if (!c || e.ctrlKey || e.metaKey || e.altKey) return;
      if (c === 'whip' && doc.activeElement && doc.activeElement.tagName === 'BUTTON' && !doc.activeElement.dataset.cmd) return;
      if (run.ride < 0) {                                   // 観戦中はボタン操作を妨げず、スクロールだけ防ぐ
        e.preventDefault(); if (c === 'whip') skipIntro(); return;
      }
      e.preventDefault();
      if (e.repeat && (c === 'whip' || c === 'paceUp' || c === 'paceDown')) return;
      command(c);
    });
    doc.addEventListener('keyup', (e) => { if (phase === 'racing' && run && run.ride >= 0 && KEYS[e.key]) e.preventDefault(); });

    $('entries').addEventListener('click', (e) => { const tr = e.target.closest('tr'); if (tr) togglePick(+tr.dataset.i); });
    $('slip').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b || phase !== 'card') return; const d = b.dataset;
      if (d.enter) { setEntered(d.enter === 'true'); refocus('[data-enter="' + d.enter + '"]'); }
      else if (d.mode) { ui.mode = d.mode === 'ride' ? 'ride' : 'watch'; A.click(); renderSlip(); }
      else if (d.ride !== undefined) { ui.rideIdx = +d.ride; A.click(); renderSlip(); refocus('[data-ride="' + d.ride + '"]'); }
      else if (d.type) { A.click(); setType(d.type); refocus('[data-type="' + d.type + '"]'); }
      else if (d.pick !== undefined) { togglePick(+d.pick, d.slot === undefined ? undefined : +d.slot); refocus('[data-pick="' + d.pick + '"]' + (d.slot === undefined ? '' : '[data-slot="' + d.slot + '"]')); }
      else if (d.stake) { ui.stake = d.stake === 'all' ? floorUnit(available()) : +d.stake; $('stake').value = ui.stake; A.click(); renderPreview(); }
      else if (d.del !== undefined) { ui.tickets.splice(+d.del, 1); if (ui.stake <= 0) ui.stake = Math.min(500, floorUnit(available())); A.click(); renderSlip(); }
    });
    $('stake').addEventListener('input', (e) => { ui.stake = e.target.value.trim() === '' ? NaN : Number(e.target.value); renderPreview(); });
    $('stake').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (complete()) addTicket(); } });
    $('btn-add').addEventListener('click', addTicket);
    $('btn-go').addEventListener('click', startRace); $('dock-go').addEventListener('click', startRace);
    $('dock-slip').addEventListener('click', () => $('slip').scrollIntoView({ behavior: 'smooth', block: 'start' }));

    $('intro').addEventListener('click', skipIntro);
    $('controls').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b || !run) return; const d = b.dataset;
      if (d.cam) ui.cam = d.cam; else if (d.speed) ui.speed = +d.speed; else if (d.watch !== undefined) { ui.watchIdx = +d.watch; ui.cam = 'watch'; } else return;
      A.click(); renderControls();
      if (run.ride >= 0 || e.detail > 0) b.blur();            // Space が直前に押したボタンへ入らないようにする
      else if (d.watch !== undefined) { const w = doc.querySelector('[data-watch="' + d.watch + '"]'); if (w) w.focus(); }
    });
    $('btn-skip').addEventListener('click', skipRace);
    doc.querySelectorAll('[data-cmd]').forEach((b) => {
      b.addEventListener('pointerdown', (e) => { if (e.button) return; e.preventDefault(); command(b.dataset.cmd); });
      b.addEventListener('click', (e) => { if (e.detail === 0) command(b.dataset.cmd); });   // キーボード・支援技術からの起動
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    });

    $('btn-mute').addEventListener('click', () => { if (!checkFresh()) return; state.muted = A.setMuted(!state.muted); save(); renderHeader(); if (!state.muted) A.click(); if (phase === 'racing') $('btn-mute').blur(); });
    root.addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) { if (e.newValue === null || storedRev() > state.rev) markStale(); } });
    $('banner-close').addEventListener('click', hideBanner);
    $('btn-paddock').addEventListener('click', openPaddock); $('btn-stable').addEventListener('click', openStable); $('btn-event').addEventListener('click', showEvent);
    $('dlg-stable').addEventListener('click', onStableClick);
    $('paddock-close').addEventListener('click', closePaddock);
    $('paddock-nums').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) toggleMark(+b.dataset.mk); });
    $('dlg-paddock').addEventListener('click', (e) => { if (e.target === $('dlg-paddock')) closePaddock(); });
    $('dlg-paddock').addEventListener('close', stopPaddock);   // Esc で閉じたときも描画を止める
    $('btn-stats').addEventListener('click', showStats); $('btn-help').addEventListener('click', showHelp);
    $('dlg-result').addEventListener('cancel', (e) => e.preventDefault());
    $('dlg-info').addEventListener('click', (e) => { if (e.target === $('dlg-info')) closeDialog($('dlg-info')); });

    doc.addEventListener('visibilitychange', () => { if (doc.hidden) A.hush(); else if (run) run.last = 0; });
    let rt = 0;
    root.addEventListener('resize', () => { root.clearTimeout(rt); rt = root.setTimeout(() => { if (phase === 'card') doc.querySelectorAll('#entries canvas').forEach((c) => { if (c.clientWidth) R.drawPortrait(c, race.horses[+c.dataset.p]); }); }, 150); });
  }
  function refocus(sel) { const el = $('slip').querySelector(sel); if (el) el.focus({ preventScroll: true }); }

  function init() {
    A.setMuted(state.muted);
    bind(); newRace();
    if (needsInitSave) { needsInitSave = false; save(); }
    showCard();
    if (state.activeRace) resumeRace(state.activeRace);
    else if (!state.seenHelp) showHelp();
  }

  root.KeibaApp = {
    init, sanitize, startRace, addTicket, setType, togglePick, skipRace, nextRace, resetAll, command,
    buyHorse, breedHorse, trainHorse, setEntered, retireHorse, chooseEvent, openStable, showEvent, openPaddock, closePaddock, toggleMark,
    getState: () => JSON.parse(JSON.stringify(state)), getPhase: () => phase, getRace: () => race, getRun: () => run, ui
  };

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init); else init();
})(window);
