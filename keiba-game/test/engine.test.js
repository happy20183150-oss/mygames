'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Data = require('../js/data.js');
const E = require('../js/engine.js');

const FAST = 40; // オッズ試行回数を減らしてテストを高速化
const make = (raceIndex, seed, extra) => E.generateRace(Object.assign({ raceIndex, seed, samples: FAST }, extra));
const finite = (v, msg) => assert.ok(typeof v === 'number' && Number.isFinite(v), msg || String(v));

/* ---------- 乱数 ---------- */
test('PRNG: 同じシードは同じ列、違うシードは違う列、0以上1未満', () => {
  const a = E.createRng(42); const b = E.createRng(42); const c = E.createRng(43);
  const xs = Array.from({ length: 200 }, () => a());
  assert.deepEqual(xs, Array.from({ length: 200 }, () => b()));
  assert.notDeepEqual(xs, Array.from({ length: 200 }, () => c()));
  assert.ok(xs.every((x) => x >= 0 && x < 1));
  assert.ok(Number.isInteger(E.createRng().seed));
});

/* ---------- 出走馬 ---------- */
test('出走馬: 8頭・枠・能力・脚質・印・スキル・ペース予想が妥当', () => {
  for (let i = 0; i < 24; i++) {
    const race = make(i % 6, 100 + i);
    assert.equal(race.info, Data.RACES[i % 6]);
    assert.equal(race.horses.length, 8);
    assert.equal(new Set(race.horses.map((h) => h.name)).size, 8);
    assert.equal(new Set(race.horses.map((h) => h.jockey)).size, 8);
    race.horses.forEach((h, k) => {
      assert.equal(h.idx, k); assert.equal(h.number, k + 1); assert.equal(h.bracket, k + 1);
      assert.ok(Data.STYLE_KEYS.includes(h.style));
      for (const s of Data.STATS) assert.ok(Number.isInteger(h.stats[s.id]) && h.stats[s.id] >= 40 && h.stats[s.id] <= 100);
      for (const a of ['turf', 'dirt', 'distance', 'heavy']) assert.ok(Data.GRADES.includes(h.apt[a]));
      assert.ok(Data.SKILLS.includes(h.skill));
      assert.ok(!h.skill.styles || h.skill.styles.includes(h.style));
      assert.ok(Data.CONDITIONS.includes(h.condition));
      assert.ok(Data.COATS.includes(h.coat));
      assert.equal(h.form.length, 3);
      assert.ok(h.form.every((f) => Number.isInteger(f) && f >= 1 && f <= 18));
      assert.ok(h.comment.length > 0);
      finite(h.rating); finite(h.winProb);
    });
    assert.deepEqual(race.horses.map((h) => h.mark).filter(Boolean).sort(), ['◎', '○', '▲', '△', '☆'].sort());
    assert.deepEqual(race.horses.map((h) => h.popularity).sort(), [1, 2, 3, 4, 5, 6, 7, 8]);
    assert.ok(['ハイペース予想', 'ミドルペース予想', 'スローペース予想'].includes(race.pace.name));
    const front = race.horses.filter((h) => h.style === '逃げ').length;
    assert.equal(race.pace.frontRunners, front);
    if (front >= 3) assert.equal(race.pace.id, 'high');
  }
});

test('出走馬: 同じシードなら出馬表もオッズも完全一致', () => {
  assert.deepEqual(make(2, 777), make(2, 777));
  assert.notDeepEqual(make(2, 777).horses, make(2, 778).horses);
});

test('天候と馬場: 雨なら良馬場にならず、晴れより道悪が多い', () => {
  const rng = E.createRng(9);
  const wet = { 晴: [0, 0], 曇: [0, 0], 雨: [0, 0] };
  for (let i = 0; i < 3000; i++) {
    const w = E.rollWeather(rng);
    wet[w.weather][0]++;
    if (w.track === '重' || w.track === '不良') wet[w.weather][1]++;
    if (w.weather === '雨') assert.notEqual(w.track, '良');
  }
  const rate = (k) => wet[k][1] / wet[k][0];
  assert.ok(rate('雨') > 0.5 && rate('晴') < 0.1 && rate('曇') < rate('雨'));
});

test('コース: 区間が隙間なく全長を覆い、周回座標が有限', () => {
  Data.RACES.forEach((info, i) => {
    const race = make(i, 5);
    const s = race.segments;
    assert.equal(s[0].from, 0); assert.equal(s[s.length - 1].to, info.distance);
    assert.equal(s[s.length - 1].type, 'home');
    for (let k = 1; k < s.length; k++) assert.equal(s[k].from, s[k - 1].to);
    for (let d = -20; d <= info.distance + 60; d += 37) { const p = E.trackPoint(race, d, 3); finite(p.x); finite(p.y); }
  });
});

/* ---------- オッズ ---------- */
test('オッズ: 5券種すべて有限で1.0倍超、組み合わせ数も正しい', () => {
  for (let i = 0; i < 6; i++) {
    const { odds } = make(i, 300 + i);
    const count = { win: 8, place: 8, quinella: 28, wide: 28, trifecta: 336 };
    for (const t of Data.BET_KEYS) {
      const vals = Object.values(odds[t]);
      assert.equal(vals.length, count[t], t);
      for (const v of vals) { finite(v); assert.ok(v > 1.0, t + ' ' + v); assert.ok(Math.abs(v * 10 - Math.round(v * 10)) < 1e-6); }
    }
  }
});

test('オッズ: 強い馬ほど低配当・複勝≦単勝・ワイド≦馬連≦3連単', () => {
  for (let i = 0; i < 12; i++) {
    const race = make(i % 6, 500 + i, { samples: 80 });
    const o = race.odds;
    const byProb = race.horses.slice().sort((a, b) => b.winProb - a.winProb);
    for (let k = 1; k < 8; k++) assert.ok(o.win[byProb[k - 1].idx] <= o.win[byProb[k].idx]);
    assert.equal(byProb[0].popularity, 1);
    for (let k = 0; k < 8; k++) assert.ok(o.place[k] <= o.win[k]);
    for (const k in o.quinella) assert.ok(o.wide[k] <= o.quinella[k]);
    const [a, b, c] = byProb.map((h) => h.idx);
    assert.ok(E.getOdds(o, 'trifecta', [a, b, c]) >= E.getOdds(o, 'quinella', [a, b]));
  }
});

test('オッズ: 控除後の期待値が1を下回り、最低オッズ以外に必勝法がない', () => {
  const race = make(2, 91, { samples: 200 });
  for (const t of Data.BET_KEYS) for (const k in race.odds[t]) {
    const v = race.odds[t][k];
    if (v > 1.1) assert.ok(v * race.odds.prob[t][k] <= 1 - E.TAKEOUT[t] + 1e-6, t + k);
  }
});

/* ---------- 馬券 ---------- */
const ORDER = [3, 5, 1, 0, 2, 4, 6, 7];
const hit = (type, picks) => E.isHit(type, picks, ORDER);

test('的中判定: 単勝・複勝', () => {
  assert.equal(hit('win', [3]), true); assert.equal(hit('win', [5]), false);
  for (const p of [3, 5, 1]) assert.equal(hit('place', [p]), true);
  for (const p of [0, 2, 7]) assert.equal(hit('place', [p]), false);
});

test('的中判定: 馬連・ワイドは順不同、3連単は着順通りのみ', () => {
  assert.equal(hit('quinella', [3, 5]), true); assert.equal(hit('quinella', [5, 3]), true);
  assert.equal(hit('quinella', [3, 1]), false);
  for (const p of [[3, 5], [5, 3], [3, 1], [1, 3], [5, 1], [1, 5]]) assert.equal(hit('wide', p), true);
  assert.equal(hit('wide', [3, 0]), false); assert.equal(hit('wide', [2, 0]), false);
  assert.equal(hit('trifecta', [3, 5, 1]), true);
  for (const p of [[5, 3, 1], [3, 1, 5], [1, 5, 3], [3, 5, 0]]) assert.equal(hit('trifecta', p), false);
});

test('払戻: オッズ×金額を整数で正確に計算（端数切り捨て）', () => {
  assert.equal(E.payoutFor(100, 1.1), 110);
  assert.equal(E.payoutFor(300, 2.3), 690);
  assert.equal(E.payoutFor(1000, 8.7), 8700);
  assert.equal(E.payoutFor(333, 1.1), 366);
  assert.equal(E.payoutFor(1, 1.9), 1);
  assert.equal(E.payoutFor(100, 1234.5), 123450);
  for (let o = 11; o < 400; o++) assert.equal(E.payoutFor(700, o / 10), 70 * o);
});

test('精算: 複数馬券の払戻・不的中・収支', () => {
  const { odds } = make(1, 12);
  const tickets = [
    { type: 'win', picks: [3], stake: 500 }, { type: 'win', picks: [0], stake: 200 },
    { type: 'place', picks: [1], stake: 300 }, { type: 'quinella', picks: [5, 3], stake: 100 },
    { type: 'wide', picks: [1, 5], stake: 100 }, { type: 'trifecta', picks: [3, 5, 1], stake: 100 },
    { type: 'trifecta', picks: [5, 3, 1], stake: 100 }
  ];
  const r = E.settleTickets(tickets, ORDER, odds);
  assert.deepEqual(r.lines.map((l) => l.hit), [true, false, true, true, true, true, false]);
  assert.equal(r.lines[0].payout, Math.round(odds.win[3] * 10) * 50);
  assert.equal(r.lines[3].payout, Math.round(odds.quinella['3-5'] * 10) * 10);
  assert.equal(r.lines[5].payout, Math.round(odds.trifecta['3-5-1'] * 10) * 10);
  assert.equal(r.lines[1].payout, 0);
  assert.equal(r.staked, 1400); assert.equal(r.hits, 5);
  assert.equal(r.paid, r.lines.reduce((a, l) => a + l.payout, 0));
  assert.equal(r.profit, r.paid - r.staked);
  assert.ok(Number.isSafeInteger(r.paid));
  assert.equal(E.settleTickets([], ORDER, odds).paid, 0);
});

test('馬券検証: 重複・範囲外・頭数違い・不正金額・残高超過を拒否', () => {
  const ok = (b, bank = 10000) => E.validateBet(b, bank).ok;
  assert.equal(ok({ type: 'win', picks: [0], stake: 100 }), true);
  assert.equal(ok({ type: 'trifecta', picks: [0, 1, 2], stake: 10000 }), true);
  assert.equal(ok({ type: 'quinella', picks: [2, 2], stake: 100 }), false);
  assert.equal(ok({ type: 'wide', picks: [4, 4], stake: 100 }), false);
  assert.equal(ok({ type: 'trifecta', picks: [1, 2, 1], stake: 100 }), false);
  for (const p of [[-1], [8], [1.5], ['1'], [NaN], [null], [], [1, 2]]) assert.equal(ok({ type: 'win', picks: p, stake: 100 }), false);
  assert.equal(ok({ type: 'win', picks: undefined, stake: 100 }), false);
  for (const s of [0, -100, NaN, Infinity, 1, 50, 99, 150, 100.5, '100', undefined, null, 10001, 10100]) assert.equal(ok({ type: 'win', picks: [0], stake: s }), false, String(s));
  for (const t of ['exacta', '', undefined, 'constructor', '__proto__']) assert.equal(ok({ type: t, picks: [0], stake: 100 }), false);
  assert.equal(ok(null), false);
  assert.equal(E.validateBet({ type: 'win', picks: [0], stake: 100 }, NaN).ok, false);
  assert.ok(E.validateBet({ type: 'win', picks: [9], stake: 1 }, 10).error.length > 0);
});

test('馬券検証: 100円単位のみ受け付ける', () => {
  const v = (stake) => E.validateBet({ type: 'win', picks: [0], stake }, 1e6);
  for (const s of [1, 50, 150, 199, 1001]) { assert.equal(v(s).ok, false, String(s)); assert.match(v(s).error, /100円/); }
  for (const s of [100, 200, 1500, 1000000]) assert.equal(v(s).ok, true, String(s));
});

test('払戻: 巨額でも安全な整数のまま上限で止まる', () => {
  assert.ok(Number.isSafeInteger(E.MAX_YEN)); assert.equal(E.MAX_YEN, 9e12);
  assert.equal(E.payoutFor(E.MAX_YEN, 29999.9), E.MAX_YEN);
  assert.equal(E.payoutFor(E.MAX_YEN, 1.1), E.MAX_YEN);
  assert.equal(E.payoutFor(8181818181800, 1.1), 8999999999980);
  assert.equal(E.payoutFor(300000000, 29999.9), 8999970000000);
  for (const bad of [[NaN, 2], [100, NaN], [-100, 2], [100, Infinity]]) assert.equal(E.payoutFor(...bad), 0);
  const { odds } = make(1, 12);
  const big = E.settleTickets([0, 1].map(() => ({ type: 'trifecta', picks: [3, 5, 1], stake: 8e12 })), ORDER, odds);
  assert.equal(big.paid, E.MAX_YEN); assert.ok(Number.isSafeInteger(big.profit));
});

test('不正な馬券は精算しても払戻ゼロ', () => {
  const { odds } = make(0, 1);
  const r = E.settleTickets([{ type: 'wide', picks: [3, 3], stake: 100 }, { type: 'win', picks: [3], stake: -500 }], ORDER, odds);
  assert.equal(r.paid, 0); assert.equal(r.staked, 0);
  assert.equal(E.getOdds(odds, 'win', [99]), null);
});

test('騎乗賞金: 3着まで、着順に応じて減る', () => {
  const race = make(5, 1);
  const p = [1, 2, 3, 4, 8].map((k) => E.jockeyPrize(race, k));
  assert.ok(p[0] > p[1] && p[1] > p[2] && p[2] > 0);
  assert.equal(p[3], 0); assert.equal(p[4], 0);
});

/* ---------- 表示 ---------- */
test('着差表記: 境界値・大差・異常値', () => {
  const cases = [[0, 'ハナ'], [0.05, 'ハナ'], [0.2, 'アタマ'], [0.3, 'クビ'], [0.5, '1/2馬身'], [0.75, '3/4馬身'], [1, '1馬身'],
    [1.25, '1 1/4馬身'], [1.5, '1 1/2馬身'], [1.75, '1 3/4馬身'], [2, '2馬身'], [2.5, '2 1/2馬身'], [3, '3馬身'], [5, '5馬身'],
    [10, '10馬身'], [10.6, '大差'], [50, '大差'], [Infinity, '大差'], [-1, 'ハナ'], [NaN, '—'], [undefined, '—']];
  for (const [v, s] of cases) assert.equal(E.formatMargin(v), s, String(v));
});

test('時計・金額の表記', () => {
  assert.equal(E.formatTime(68.34), '1:08.3'); assert.equal(E.formatTime(59.97), '1:00.0');
  assert.equal(E.formatTime(34.5), '34.5'); assert.equal(E.formatTime(NaN), '--.-');
  assert.equal(E.formatYen(1234567), '¥1,234,567'); assert.equal(E.formatYen(0), '¥0');
});

/* ---------- レース ---------- */
function checkResult(race, res) {
  assert.equal(res.complete, true);
  assert.deepEqual(res.rows.map((r) => r.rank), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(res.order.slice().sort(), [0, 1, 2, 3, 4, 5, 6, 7]);
  res.rows.forEach((r, k) => {
    finite(r.time); finite(r.last3f); finite(r.margin);
    assert.ok(r.time > race.distance / 20 && r.time < race.distance / 13, race.name + ' ' + r.time);
    assert.ok(r.last3f > 28 && r.last3f < 48 && r.last3f < r.time, 'last3f ' + r.last3f);
    if (k) { assert.ok(r.time >= res.rows[k - 1].time); assert.ok(r.marginText.length > 0); }
  });
}

test('レース: 毎ステップ全状態が有限、ゴール後のステップも安全', () => {
  const race = make(3, 8);
  const sim = E.createSim(race, { seed: 4, playerIdx: 2 });
  let guard = 0;
  while (!sim.finished && guard++ < 20000) {
    sim.step(1 / 60);
    for (const r of sim.runners) for (const k of ['dist', 'lane', 'v', 'energy', 'heat', 'prevDist']) finite(r[k], k);
    for (const r of sim.runners) assert.ok(r.lane >= 0 && r.lane <= E.MAX_LANE && r.v >= 0);
  }
  assert.ok(sim.finished);
  checkResult(race, sim.result());
  const before = sim.result().order;
  for (let i = 0; i < 200; i++) sim.step(0.05);
  assert.deepEqual(sim.result().order, before);
});

test('レース: 同一シードは同一結果、フレームレートにも依存しない', () => {
  const race = make(4, 21);
  const run = (dt) => { const s = E.createSim(race, { seed: 'fix' }); while (!s.finished) s.step(dt); return s; };
  const a = run(1 / 60); const b = run(1 / 60); const c = run(0.1);
  assert.deepEqual(a.result().rows, b.result().rows);
  assert.deepEqual(a.result().rows, c.result().rows);
  assert.deepEqual(a.events, b.events);
  assert.deepEqual(E.simulateRace(race, { seed: 'fix' }).order, a.result().order);
  const times = new Set(Array.from({ length: 6 }, (_, i) => E.simulateRace(race, { seed: i }).time));
  assert.ok(times.size > 1);
});

test('レース: 異常なdtは丸められる', () => {
  const sim = E.createSim(make(0, 3), { seed: 1 });
  for (const dt of [NaN, -5, Infinity, undefined, 0]) sim.step(dt);
  assert.equal(sim.t, 0);
  sim.step(9999);
  assert.ok(sim.t <= 0.26);
});

test('レース: 実況イベントが揃い、日本語テキストに変換できる', () => {
  const race = make(2, 55);
  const res = E.simulateRace(race, { seed: 5 });
  const types = new Set(res.events.map((e) => e.type));
  for (const t of ['start', 'settle', 'order', 'pace', 'corner3', 'corner4', 'spurt', 'straight', 'r400', 'r200', 'goal', 'done']) assert.ok(types.has(t), t);
  for (const e of res.events) {
    const c = E.commentary(e, race, E.createRng(1));
    if (c) { assert.ok(c.text.length > 3); assert.ok(!/[{}]|undefined|NaN/.test(c.text), c.text); }
  }
  assert.equal(res.events.find((e) => e.type === 'goal').idx, res.order[0]);
});

/* ---------- 騎乗 ---------- */
function ride(race, seed, idx, plan) {
  const sim = E.createSim(race, { seed, playerIdx: idx, fixedDt: 1 / 15 });
  const memo = {};
  while (!sim.finished) {
    const r = sim.runners[idx];
    if (plan && !r.finished) plan(sim, r, race.distance - r.dist, memo);
    sim.step(1 / 15);
  }
  const res = sim.result();
  return { rank: res.order.indexOf(idx) + 1, time: sim.runners[idx].finishTime, sim, res };
}
const goodRide = (sim, r, rem, m) => {
  if (rem < 560 && r.pace < 1) sim.command('paceUp');
  if (rem < 360 && r.heat < 62 && sim.t > (m.next || 0)) { sim.command('whip'); m.next = sim.t + 1.5; }
};

/** 早仕掛けベンチマーク：残りfromで仕掛け、残り600mから約1.7秒ごとにムチ */
const pushPlan = (from, whipFrom = 600) => (sim, r, rem, m) => {
  if (rem <= from && r.pace < 1) sim.command('paceUp');
  if (rem <= whipFrom && sim.t >= (m.next || 0)) { sim.command('whip'); m.next = sim.t + 1.7; }
};

test('騎乗: 適切な仕掛けとムチは、何もしない騎乗より明確に速い', () => {
  let better = 0; let gain = 0; let n = 0;
  for (let i = 0; i < 12; i++) {
    const race = make(i % 6, 900 + i);
    const idx = (i * 3) % 8;
    const passive = ride(race, i, idx, null);
    const active = ride(race, i, idx, goodRide);
    checkResult(race, active.res);
    if (active.time < passive.time) better++;
    gain += passive.time - active.time; n++;
  }
  assert.ok(better >= 9, 'better ' + better);
  assert.ok(gain / n > 0.2, 'gain ' + gain / n);
});

test('騎乗: ペース・コース取り・ムチが状態に反映される', () => {
  const race = make(2, 31);
  const hold = E.createSim(race, { seed: 1, playerIdx: 0 }); const push = E.createSim(race, { seed: 1, playerIdx: 0 });
  for (let i = 0; i < 60; i++) { hold.step(0.2); push.step(0.2); }
  assert.equal(hold.command('paceDown'), 'ok'); assert.equal(hold.command('paceDown'), false);
  assert.equal(push.command('paceUp'), 'ok');
  for (let i = 0; i < 150; i++) { hold.step(0.2); push.step(0.2); }
  assert.ok(push.runners[0].dist > hold.runners[0].dist + 5);
  assert.ok(push.runners[0].energy < hold.runners[0].energy);

  const out = E.createSim(race, { seed: 2, playerIdx: 7 });
  for (let i = 0; i < 100; i++) out.step(0.2);
  const lane0 = out.runners[7].lane;
  assert.equal(out.command('out'), 'ok'); assert.equal(out.command('out'), 'ok');
  for (let i = 0; i < 25; i++) out.step(0.2);
  assert.ok(out.runners[7].lane > lane0 + 0.8);
  assert.equal(out.command('whip'), 'early');
  assert.equal(out.command('バック転'), false);
});

/** 条件に合う馬が出るレースを探す */
function findMount(ok) {
  for (let s = 0; s < 80; s++) { const race = make(s % 6, 3000 + s, { samples: 20 }); const h = race.horses.find((x) => ok(x, race)); if (h) return { race, idx: h.idx }; }
  throw new Error('該当馬なし');
}

test('騎乗: 残り600mの初ムチで勝負スキル発動、連打はオーバーヒート', () => {
  const { race, idx } = findMount((h) => h.skill.kind === 'active');
  const sim = E.createSim(race, { seed: 3, playerIdx: idx }); const me = sim.runners[idx];
  while (race.distance - me.dist > 500) sim.step(0.1);
  assert.equal(me.skillFired, false, '騎乗中の勝負スキルは自動では出ない');
  const e0 = me.energy;
  assert.equal(sim.command('whip'), 'skill');
  assert.ok(sim.events.some((e) => e.type === 'skill' && e.idx === idx));
  const got = [];
  assert.equal(sim.command('whip'), false, '同時連打は無効');
  for (let i = 0; i < 14 && got[got.length - 1] !== 'overheat'; i++) { for (let k = 0; k < 3; k++) sim.step(0.2); got.push(sim.command('whip')); }
  assert.ok(got.includes('overheat'));
  assert.equal(sim.command('whip'), false, 'オーバーヒート中は無効');
  assert.ok(me.energy < e0 + race.horses[idx].skill.energy);
});

test('騎乗: 自動発動スキルは1回だけ。初ムチでは再発動しない', () => {
  for (const id of ['mypace', 'startdash', 'rocket', 'heart']) {
    const { race, idx } = findMount((h) => h.skill.id === id);
    const sim = E.createSim(race, { seed: 5, playerIdx: idx }); const me = sim.runners[idx];
    while (race.distance - me.dist > E.FINAL_RUN) sim.step(1 / 30);
    assert.equal(me.skillFired, true, id + ' は残り600mまでに自動発動');
    const until = me.skillUntil; const e0 = me.energy;
    assert.equal(sim.command('whip'), 'ok');
    assert.equal(me.skillUntil, until); assert.ok(me.energy < e0);
    while (!sim.finished) { sim.step(0.1); if (me.heat < 50) sim.command('whip'); }
    assert.equal(sim.events.filter((e) => e.type === 'skill' && e.idx === idx).length, 1, id);
  }
});

test('騎乗: rideSpurt は騎乗馬自身の残り600mで1回だけ、その瞬間からムチが使える', () => {
  for (const seed of [1, 2, 3]) {
    const race = make(2, 40 + seed); const idx = race.horses.find((h) => h.style === '追込').idx;
    const sim = E.createSim(race, { seed, playerIdx: idx }); const me = sim.runners[idx]; let prev = Infinity;
    for (;;) {
      const fired = sim.events.some((e) => e.type === 'rideSpurt'); const rem = race.distance - me.dist;
      assert.equal(fired, rem <= E.FINAL_RUN);
      if (fired) break;
      assert.equal(sim.command('whip'), 'early'); prev = rem; sim.step(1 / 30);
    }
    assert.ok(prev > E.FINAL_RUN); assert.ok(['ok', 'skill'].includes(sim.command('whip')));
    const own = sim.events.find((e) => e.type === 'rideSpurt'); const lead = sim.events.find((e) => e.type === 'spurt');
    assert.equal(own.idx, idx); assert.ok(own.t > lead.t, '先頭馬の合図とは別'); assert.equal(E.commentary(own, race), null);
    while (!sim.finished) sim.step(0.1);
    assert.equal(sim.events.filter((e) => e.type === 'rideSpurt').length, 1);
  }
  assert.ok(!E.simulateRace(make(2, 41), { seed: 1 }).events.some((e) => e.type === 'rideSpurt'));
});

test('スタート: 1番が出遅れても他馬は待たずに加速する', () => {
  const check = (race, seed) => {
    const sim = E.createSim(race, { seed });
    sim.runners.forEach((r, i) => { r.startDelay = i ? 0.05 : 0.8; });
    while (sim.t < 0.4 - 1e-9) sim.step(1 / 30);
    assert.equal(sim.runners[0].dist, 0);
    for (const r of sim.runners.slice(1)) assert.ok(r.v > 2 && r.dist > 0.3, r.idx + 1 + '番 v=' + r.v.toFixed(2) + ' d=' + r.dist.toFixed(2));
    while (sim.t < 6) sim.step(1 / 30);
    for (const r of sim.runners.slice(1)) assert.ok(r.v > 13, '6秒後 v=' + r.v);
  };
  for (let i = 0; i < 6; i++) check(make(i, 60 + i), i);
  // 報告された再現条件: 高松宮記念 カード0・レース27（乱数どおりの出遅れ）
  const race = make(0, 0); const sim = E.createSim(race, { seed: 27 });
  while (sim.t < 0.4 - 1e-9) sim.step(1 / 30);
  const off = sim.runners.filter((r) => r.startDelay < 0.21);
  assert.ok(off.length >= 5); for (const r of off) assert.ok(r.v > 1.2, r.idx + 1 + '番 v=' + r.v);
  check(race, 27);
});

test('写真判定: 1着馬のゴール時刻の位置が正確に復元される', () => {
  for (let i = 0; i < 12; i++) for (const dt of [1 / 60, 0.1]) {
    const race = make(i % 6, 70 + i, { samples: 20 }); const sim = E.createSim(race, { seed: i });
    assert.equal(sim.finishSnapshot(), null);
    while (!sim.finished) sim.step(dt);
    const snap = sim.finishSnapshot(); const res = sim.result();
    assert.equal(snap.winner, res.order[0]); assert.equal(snap.time, res.time);
    assert.ok(Math.abs(snap.runners[snap.winner].dist - race.distance) < 0.01);
    for (const r of snap.runners) { assert.ok(r.dist <= race.distance + 1e-6); finite(r.lane); }
    const d2 = race.distance - snap.runners[res.order[1]].dist;
    if (res.rows[1].margin < 1) assert.ok(Math.abs(d2 - res.rows[1].margin * E.HORSE_LEN) < 0.2, '2着差 ' + d2);
  }
});

test('振り返り: 全馬に自然な1行コメントが付く', () => {
  const seen = new Set();
  for (let i = 0; i < 12; i++) {
    const race = make(i % 6, 80 + i, { samples: 20 });
    const { sim } = ride(race, i, i % 8, i % 3 ? pushPlan(i % 2 ? 1100 : 600) : null);
    for (let k = 0; k < 8; k++) {
      const t = E.reviewRace(sim, k, k === i % 8); seen.add(t.split('：')[1].replace(/[0-9.]+/g, ''));
      assert.ok(t.startsWith(race.horses[k].name) && !/undefined|NaN|null/.test(t) && !t.includes('\n'), t);
    }
  }
  assert.ok(seen.size >= 5, '種類 ' + seen.size);
});

test('騎乗: 騎乗馬を指定しなければ操作は無効', () => {
  const sim = E.createSim(make(0, 2), { seed: 1 });
  for (const c of ['paceUp', 'in', 'whip']) assert.equal(sim.command(c), false);
  assert.equal(E.createSim(make(0, 2), { seed: 1, playerIdx: 99 }).playerIdx, -1);
});

/* ---------- バランス ---------- */
test('バランス: 6競走×240戦で全脚質に勝機があり、NaNも停止もない', () => {
  const wins = { 逃げ: 0, 先行: 0, 差し: 0, 追込: 0 };
  let races = 0; let favWins = 0;
  for (let i = 0; i < 120; i++) {
    const race = make(i % 6, 2000 + i, { samples: 20 });
    for (let k = 0; k < 2; k++) {
      const res = E.simulateRace(race, { seed: i + ':' + k, fixedDt: 1 / 15 });
      checkResult(race, res);
      const w = race.horses[res.order[0]];
      wins[w.style]++; races++;
      if (w.popularity === 1) favWins++;
    }
  }
  assert.ok(races >= 100);
  for (const s of Data.STYLE_KEYS) {
    const share = wins[s] / races;
    assert.ok(share > 0.05 && share < 0.65, s + ' ' + share);
  }
  const fav = favWins / races;
  assert.ok(fav > 0.2 && fav < 0.6, '1番人気勝率 ' + fav);
});

test('経済: 平均的な馬券の長期回収率が妥当（必勝でも絶望でもない）', () => {
  const back = { win: 0, place: 0, quinella: 0, wide: 0 }; let n = 0;
  for (let i = 0; i < 36; i++) {
    const race = make(i % 6, 5000 + i, { samples: 100 });
    const fav = race.horses.slice().sort((a, b) => a.popularity - b.popularity).map((h) => h.idx);
    for (let k = 0; k < 6; k++) {
      const { order } = E.simulateRace(race, { seed: 'eco' + k, fixedDt: 0.1, silent: true });
      n++;
      back.win += E.settleTicket({ type: 'win', picks: [fav[0]], stake: 100 }, order, race.odds).payout;
      back.place += E.settleTicket({ type: 'place', picks: [fav[0]], stake: 100 }, order, race.odds).payout;
      back.quinella += E.settleTicket({ type: 'quinella', picks: fav.slice(0, 2), stake: 100 }, order, race.odds).payout;
      back.wide += E.settleTicket({ type: 'wide', picks: fav.slice(0, 2), stake: 100 }, order, race.odds).payout;
    }
  }
  for (const t in back) { const roi = back[t] / (n * 100); assert.ok(roi > 0.5 && roi < 1.12, t + ' ' + roi.toFixed(3)); }
});

test('経済: 騎乗補正オッズで早仕掛け連打は儲からず、上手い騎乗は何もしない騎乗に勝る', () => {
  const plans = { p900: pushPlan(900), p1100: pushPlan(1100), skilled: pushPlan(700, 400), passive: null };
  const sum = {}; let n = 0;
  for (const k in plans) sum[k] = { back: 0, wins: 0, time: 0, top3: 0 };
  for (let i = 0; i < 12; i++) {
    const race = make(i % 6, i, { samples: 20 });
    for (let idx = 0; idx < 8; idx++) {
      const odds = E.rideOdds(race, idx, { samples: 90 });
      assert.equal(E.rideOdds(race, idx), odds, '表示と精算で同じオッズ');
      for (let z = 0; z < 3; z++) {
        n++;
        for (const k in plans) {
          const r = ride(race, 'roi' + i + ':' + z, idx, plans[k]); const s = sum[k];
          s.back += E.settleTicket({ type: 'win', picks: [idx], stake: 100 }, r.res.order, odds).payout / 100;
          s.wins += r.rank === 1; s.top3 += r.rank <= 3; s.time += r.time;
        }
      }
    }
  }
  const roi = (sum.p900.back + sum.p1100.back) / (2 * n);
  assert.ok(roi > 0.45 && roi < 1.08, '早仕掛けROI ' + roi.toFixed(3));
  assert.ok(sum.p900.back / n < 1.08 && sum.p1100.back / n < 1.08);
  assert.ok(sum.skilled.back / n < 1.25, '上手い騎乗ROI ' + sum.skilled.back / n);
  assert.ok(sum.skilled.wins > sum.passive.wins * 3 + 10, sum.skilled.wins + ' vs ' + sum.passive.wins);
  assert.ok(sum.skilled.wins > sum.p1100.wins && sum.skilled.top3 > sum.p1100.top3);
  assert.ok(sum.passive.time - sum.skilled.time > 0.3 * n);
});

test('騎乗補正オッズ: 騎乗馬は通常より低配当寄り、わざと負けても他馬の馬券で得をしない', () => {
  let shorter = 0; let n = 0; let back = 0; let m = 0;
  for (let i = 0; i < 6; i++) {
    const race = make(i, 20 + i, { samples: 120 });
    const [fav, rival] = race.horses.slice().sort((a, b) => a.popularity - b.popularity).map((h) => h.idx);
    for (const idx of [fav, rival, 7 - fav]) { n++; if (E.rideOdds(race, idx, { samples: 120 }).win[idx] <= race.odds.win[idx]) shorter++; }
    const odds = E.rideOdds(race, fav);
    for (const t of Data.BET_KEYS) for (const v of Object.values(odds[t])) { finite(v); assert.ok(v >= 1.1); }
    for (let z = 0; z < 80; z++) {                          // 1番人気を抑え続けて2番人気の単勝を買う（補正なしなら回収率は1を超える）
      const res = E.simulateRace(race, { seed: 'throw' + z, playerIdx: fav, fixedDt: 0.125, silent: true, pilot: (sim, x) => { if (x.pace > -1) sim.command('paceDown'); } });
      m++; back += E.settleTicket({ type: 'win', picks: [rival], stake: 100 }, res.order, odds).payout / 100;
    }
  }
  assert.ok(shorter / n >= 0.6, shorter + '/' + n); assert.ok(back / m < 1.1, 'ROI ' + back / m);
});
