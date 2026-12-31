'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Data = require('../js/data.js');
const S = require('../js/stable.js');
const E = require('../js/engine.js');

const make = (raceIndex, seed, extra) => E.generateRace(Object.assign({ raceIndex, seed, samples: 20, v2: true }, extra));
const mean = (h) => Object.values(h.stats).reduce((a, b) => a + b, 0) / 4;
const state = (extra) => Object.assign({ season: 1, raceIndex: 0, raceSeed: 100, bankroll: 10000, owned: null, ownedEntered: false, hallOfFame: [], trainedRaceKey: '', proJockeyBonus: false, eventState: null, rivals: [] }, extra);
const horse = (extra) => Object.assign(S.scout(1, 7)[1].horse, extra);
const copy = (v) => JSON.parse(JSON.stringify(v));
function checkHorse(h) {
  for (const s of Data.STATS) assert.ok(Number.isInteger(h.stats[s.id]) && h.stats[s.id] >= 48 && h.stats[s.id] <= 99, h.name + ' ' + s.id + ' ' + h.stats[s.id]);
  assert.deepEqual(S.sanitizeOwned(copy(h)), h, '保存しても欠けない');
}

/* ---------- スカウト・配合 ---------- */
test('スカウト: 無料の預託馬1頭と購入馬2頭。能力は48〜99で、シードごとに決まる', () => {
  let sum = [0, 0, 0];
  for (let i = 0; i < 300; i++) {
    const list = S.scout(1 + i % 5, i * 31);
    assert.deepEqual(list, S.scout(1 + i % 5, i * 31));
    assert.deepEqual(list.map((c) => c.price), [0, 3000, 5000]); assert.deepEqual(list.map((c) => c.horse.origin), ['lease', 'buy', 'buy']);
    for (const k of ['name', 'style', 'skill']) assert.equal(new Set(list.map((c) => c.horse[k])).size, 3, k);
    list.forEach((c, k) => { checkHorse(c.horse); sum[k] += mean(c.horse) / 300; });
  }
  assert.notDeepEqual(S.scout(1, 1), S.scout(1, 2)); assert.notDeepEqual(S.scout(1, 1), S.scout(2, 1));
  assert.ok(sum[0] < sum[1] && sum[1] < sum[2] && sum[2] < 78, sum.join());
});

test('配合: 脚質・毛色・スキルを受け継ぎ、世代を重ねても強くならない', () => {
  let coat = 0; let style = 0; let total = 0; const n = 400;
  let parent = horse();
  for (let i = 0; i < n; i++) {
    const list = S.partners(1 + i, i); assert.equal(new Set(list.map((x) => x.id)).size, 3); assert.deepEqual(list, S.partners(1 + i, i));
    const sire = list[i % 3]; const foal = S.breed(parent, sire, 1 + i, i);
    assert.deepEqual(foal, S.breed(parent, sire, 1 + i, i)); checkHorse(foal);
    assert.ok([parent.skill, sire.skill].includes(foal.skill)); assert.ok(Data.NICKS[sire.line].includes(foal.nicks)); assert.equal(foal.origin, 'bred');
    coat += [parent.coat, sire.coat].includes(foal.coat); style += [parent.style, sire.style].includes(foal.style); total += mean(foal);
    parent = foal; for (const k in parent.stats) parent.stats[k] = 99;   // 毎世代、限界まで鍛えたとしても
  }
  assert.ok(coat / n > 0.65 && style / n > 0.8); assert.ok(total / n < 78, '平均 ' + total / n);
});

/* ---------- 調教 ---------- */
test('調教: 1レース1回だけ。能力は+1〜3で99止まり、保存しても回数は戻らない', () => {
  for (const [id, keys] of [['slope', ['speed', 'burst']], ['wood', ['stamina', 'guts']]]) for (let i = 0; i < 40; i++) {
    const s = state({ owned: horse({ fatigue: 0 }), raceSeed: i }); const before = copy(s.owned);
    assert.equal(S.applyTraining(s, id).ok, true);
    for (const x of Data.STATS) { const d = s.owned.stats[x.id] - before.stats[x.id]; if (keys.includes(x.id)) assert.ok(d >= 1 && d <= 3); else assert.equal(d, 0); }
    assert.equal(s.owned.fatigue, id === 'slope' ? 22 : 18);
    const again = copy(s); assert.equal(S.applyTraining(again, 'rest').ok, false); assert.deepEqual(again, copy(s));
    s.raceIndex++; assert.equal(S.canTrain(s), true, '次のレースではまた調教できる');
  }
  const top = state({ owned: horse() }); for (const k in top.owned.stats) top.owned.stats[k] = 98;
  S.applyTraining(top, 'slope'); assert.equal(top.owned.stats.speed, 99); assert.equal(top.owned.stats.burst, 99);
  assert.equal(S.applyTraining(state(), 'wood').ok, false); assert.equal(S.applyTraining(state({ owned: horse() }), 'doping').ok, false);
});

test('調教: 疲労は3段階表示。放牧で疲労と調子が戻り、ゲート練習で出遅れが減る', () => {
  assert.deepEqual([0, 39, 40, 69, 70, 100].map((v) => S.fatigueStage(v).name), ['元気', '元気', 'やや疲れ', 'やや疲れ', '要休養', '要休養']);
  const s = state({ owned: horse({ fatigue: 80, condition: 'bad' }) }); S.applyTraining(s, 'rest');
  assert.equal(s.owned.fatigue, 40); assert.equal(s.owned.condition, 'good');
  const g = state({ owned: horse({ fatigue: 0, condition: 'normal', gate: 0 }) }); const risk = S.raceEntry(g.owned, 'k').lateRisk;
  S.applyTraining(g, 'gate'); assert.equal(g.owned.condition, 'good'); assert.equal(g.owned.fatigue, 12); assert.ok(S.raceEntry(g.owned, 'k').lateRisk < risk);
  const worn = state({ owned: horse({ fatigue: 90 }) }); const before = worn.owned.stats.speed; S.applyTraining(worn, 'slope'); assert.equal(worn.owned.stats.speed, before + 1, '疲れ切った体では伸びない');
});

test('疲労: 要休養のまま使うと調子を落としやすく、出走で疲れ、休めば回復する', () => {
  const drop = (fatigue) => { let n = 0; for (let i = 0; i < 300; i++) { const h = horse({ fatigue, condition: 'good' }); n += S.raceEntry(h, 'r' + i).condition !== 'good'; assert.equal(h.condition, 'good', '元の馬は変えない'); } return n / 300; };
  assert.equal(drop(20), 0); assert.ok(drop(55) > 0.1 && drop(55) < 0.4); assert.ok(drop(85) > 0.6);
  const run = horse({ fatigue: 20 }); S.afterRace(run, 'k', 2, 1200);
  assert.equal(run.fatigue, 50); assert.deepEqual(run.record, { runs: 1, wins: 0, top3: 1, prize: 1200 }); assert.equal(run.form[2], 2);
  const off = horse({ fatigue: 60 }); S.afterRace(off, 'k', 0, 0); assert.equal(off.fatigue, 35); assert.equal(off.record.runs, 0);
});

test('引退: 殿堂は最大12頭、古い順に入れ替わる', () => {
  const s = state(); for (let i = 1; i <= 15; i++) { s.season = i; s.owned = S.scout(i, i)[0].horse; S.retire(s); assert.equal(s.owned, null); }
  assert.equal(s.hallOfFame.length, 12); assert.equal(s.hallOfFame[0].season, 4); assert.deepEqual(S.sanitizeHall(copy(s.hallOfFame)), s.hallOfFame);
});

/* ---------- 愛馬の出走 ---------- */
test('愛馬の出走: 8枠の1つに入り、ほかの馬と気配は動かず、オッズは愛馬の強さを反映する', () => {
  for (let i = 0; i < 12; i++) {
    const own = S.scout(1, i)[1].horse; const entry = (h) => S.raceEntry(h, 'k');
    const off = make(i % 6, i); const on = make(i % 6, i, { owned: entry(own) });
    assert.equal(on.horses.length, 8); assert.equal(on.horses.filter((h) => h.owned).length, 1); const me = on.horses[on.ownedIdx];
    assert.equal(me.name, own.name); assert.equal(me.tag, '★愛馬'); assert.ok(Data.CONDITIONS.includes(me.condition) && Data.SKILLS.includes(me.skill) && Data.COATS.includes(me.coat));
    assert.equal(new Set(on.horses.map((h) => h.name)).size, 8); assert.equal(new Set(on.horses.map((h) => h.jockey)).size, 8);
    on.horses.forEach((h, k) => { if (!h.owned) { assert.deepEqual(h.stats, off.horses[k].stats); assert.equal(h.paddock, off.horses[k].paddock); } });
    const weak = copy(own); const strong = copy(own); for (const k in own.stats) { weak.stats[k] = 55; strong.stats[k] = 99; }
    assert.ok(make(i % 6, i, { owned: entry(strong), samples: 120 }).horses[on.ownedIdx].winProb > make(i % 6, i, { owned: entry(weak), samples: 120 }).horses[on.ownedIdx].winProb);
  }
});

test('愛馬の馬券: オッズ込みの回収率に偏りがなく、確実に儲かる抜け道にならない', () => {
  let back = 0; let n = 0;
  for (let i = 0; i < 48; i++) {
    const race = make(i % 6, 700 + i, { samples: 160, owned: S.raceEntry(S.scout(2, i)[i % 3].horse, 'k' + i, i % 2 === 0) });
    for (let k = 0; k < 24; k++) { n++; if (E.simulateRace(race, { seed: 'own' + k, silent: true, fixedDt: 0.125 }).order[0] === race.ownedIdx) back += race.odds.win[race.ownedIdx]; }
  }
  assert.ok(back / n < 1.1, 'ROI ' + (back / n).toFixed(3));
});

test('馬主賞金: 購入馬は全額、預託馬は半額。騎乗賞金は半額だけ加わる', () => {
  const race = make(5, 1); const buy = horse(); const lease = horse({ origin: 'lease' });
  assert.deepEqual(S.prizes(race, 1, buy, false), { owner: 8000, jockey: 0 }); assert.deepEqual(S.prizes(race, 1, buy, true), { owner: 8000, jockey: 4000 });
  assert.deepEqual(S.prizes(race, 2, lease, true), { owner: 1600, jockey: 1600 }); assert.deepEqual(S.prizes(race, 4, buy, true), { owner: 0, jockey: 0 });
});

/* ---------- できごと ---------- */
test('できごと: 14種以上、一般と愛馬の両方があり、効果は小さな範囲に収まる', () => {
  assert.ok(Data.EVENTS.length >= 14); assert.ok(Data.EVENTS.filter((e) => !e.own).length >= 8); assert.ok(Data.EVENTS.filter((e) => e.own).length >= 6);
  assert.equal(new Set(Data.EVENTS.map((e) => e.id)).size, Data.EVENTS.length);
  for (const e of Data.EVENTS) {
    assert.ok(e.choices.length >= 2 && e.choices.length <= 3); assert.ok(e.text.length <= 40, e.id);
    for (const c of e.choices) {
      const f = c.effect; assert.ok(Object.keys(f).length > 0); assert.ok(f.clue || c.done, e.id);
      assert.ok((f.cost || 0) <= 500 && (f.cash || 0) <= 300 && Math.abs(f.fatigue || 0) <= 20 && Math.abs(f.condition || 0) <= 1 && (f.gate || 0) <= 1);
      if (f.cash) assert.ok(f.fatigue > 0, '収入には必ず代償がある');
    }
  }
});

test('できごと: 抽選はレースごとに固定。愛馬のできごとは愛馬がいるときだけ、強風の話は強い風の日だけ', () => {
  const seen = new Set();
  for (let i = 0; i < 900; i++) {
    const s = state({ raceSeed: i, raceIndex: i % 6, owned: i % 2 ? horse() : null }); const ev = S.rollEvent(s); assert.deepEqual(ev, S.rollEvent(s)); seen.add(ev.id);
    const def = Data.EVENTS.find((e) => e.id === ev.id); if (def.own) assert.ok(s.owned); if (def.windy) assert.notEqual(make(i % 6, i, { samples: 20 }).wind, '無風');
  }
  assert.equal(seen.size, Data.EVENTS.length, '全種類が実際に出る');
});

test('できごと: 確定は1回だけ。全選択肢が正しい情報か、範囲内の変化を返す', () => {
  for (const def of Data.EVENTS) def.choices.forEach((c, idx) => {
    for (let i = 0; i < 6; i++) {
      const s = state({ raceIndex: i, raceSeed: 40 + i, owned: def.own ? horse({ fatigue: 50, condition: 'normal' }) : null }); const race = make(i, 40 + i);
      s.eventState = { key: S.raceKey(s), id: def.id, resolved: false, choiceIdx: -1, summary: '', effect: null };
      const before = copy(s); const r = S.resolveEvent(s, idx, race, s.bankroll); assert.equal(r.ok, true, def.id);
      assert.ok(r.text.length > 5 && r.text.length <= 60 && !/undefined|NaN|0\.00/.test(r.text), r.text);
      assert.equal(s.bankroll, before.bankroll - (c.effect.cost || 0) + (c.effect.cash || 0)); if (def.own) checkHorse(s.owned);
      const has = (h) => r.text.includes(h.number + '番' + h.name); const at = (k) => race.horses.find((h) => h.paddock === k);
      if (c.effect.clue === 'hot' || c.effect.clue === 'hotPair') assert.ok(has(at('hot')) && !has(at('tense')));
      if (c.effect.clue === 'tensePair') assert.ok(has(at('tense')) && !has(at('hot')));
      if (c.effect.clue === 'stamina') assert.equal(race.horses.find(has).stats.stamina, Math.max(...race.horses.map((h) => h.stats.stamina)));
      const once = copy(s); for (const k of [0, 1]) assert.equal(S.resolveEvent(s, k, race, 9999).ok, false); assert.deepEqual(copy(s), once);
      assert.deepEqual(S.sanitizeEvent(copy(s.eventState), S.raceKey(s)), s.eventState); assert.equal(S.sanitizeEvent(s.eventState, '9:9:9'), null);
    }
  });
  const poor = state({ bankroll: 500 }); poor.eventState = { key: S.raceKey(poor), id: 'memo', resolved: false, choiceIdx: -1 };
  assert.equal(S.resolveEvent(poor, 0, make(0, 100), 500).ok, false); assert.equal(poor.bankroll, 500);
});

/* ---------- ライバル ---------- */
test('ライバル: 1・2着馬を最大4頭まで記録し、のちのG1に肩書きつきで自動出走する', () => {
  let derby = 0; let autumn = 0; let crown = 0;
  for (let z = 0; z < 25; z++) {
    let rivals = [];
    for (let i = 0; i < 6; i++) {
      const race = make(i, z * 50 + i, { rivals, legend: null }); const inRace = race.horses.filter((h) => h.rival);
      assert.ok(inRace.length <= 3); assert.equal(new Set(race.horses.map((h) => h.name)).size, 8);
      for (const h of inRace) { const src = rivals.find((r) => r.name === h.name); assert.deepEqual(h.stats, src.stats); assert.equal(h.tag, Data.RIVAL_TITLES[src.title].name); }
      if (i === 2) { derby += inRace.length; assert.ok(inRace.every((h) => h.age === 3)); crown += inRace.some((h) => h.tag === '皐月賞馬'); }
      if (i === 4) { autumn += inRace.length; }
      const { order } = E.simulateRace(race, { seed: z, silent: true, fixedDt: 0.125 }); rivals = S.updateRivals(rivals, race, order);
      assert.ok(rivals.length <= 4); assert.ok(rivals.some((r) => r.name === race.horses[order[0]].name)); assert.deepEqual(S.sanitizeRivals(copy(rivals)), rivals);
    }
    const next = S.nextSeasonRivals(rivals); assert.ok(next.length <= 1);
    if (next.length) { assert.equal(next[0].title, 'champion'); assert.ok(next[0].age >= 4); assert.equal(E.pickRivals(next, Data.RACES[2]).length, 0, '古馬はダービーに出られない'); }
  }
  assert.ok(crown >= 22, '皐月賞馬のダービー参戦 ' + crown + '/25');   // 芝がまるで合わない勝ち馬だけは回避する
  assert.ok(derby / 25 >= 1.4 && autumn / 25 >= 2, derby / 25 + ' / ' + autumn / 25);
});

/* ---------- 風・伝説馬 ---------- */
test('風: 約35%のレースで吹き、向かい風は先頭の馬に厳しく、追い風は時計が速い', () => {
  const windy = Array.from({ length: 2000 }, (_, i) => E.windFor(Data.RACES[i % 6], i)).filter((w) => w !== '無風').length / 2000; assert.ok(windy > 0.31 && windy < 0.39, String(windy));
  const run = (wind) => {
    let time = 0; let front = 0; let n = 0; let prob = 0;
    for (let i = 0; i < 36; i++) {
      const race = make(i % 6, 300 + i, { wind, legend: null, samples: 60 }); assert.equal(race.wind, wind);
      race.horses.forEach((h) => { if (h.style === '逃げ') prob += race.odds.prob.win[h.idx]; });
      for (let k = 0; k < 10; k++) { const r = E.simulateRace(race, { seed: 'w' + k, silent: true, fixedDt: 0.125 }); n++; time += r.time; front += race.horses[r.order[0]].style === '逃げ'; }
    }
    return { time: time / n, front: front / n, prob: prob / 36 };
  };
  const head = run('向かい風'); const tail = run('追い風'); const calm = run('無風');
  assert.ok(tail.time < calm.time && calm.time < head.time); assert.ok(head.front < tail.front); assert.ok(head.prob < tail.prob, 'オッズにも風が反映される');
  for (const x of [head, tail]) assert.ok(x.front > 0.08 && x.front < 0.4);
});

test('伝説の招待馬: 6頭。1シーズン平均1〜2回、名前は重複せず、肩書きと固有の実況がつく', () => {
  assert.equal(Data.LEGENDS.length, 6); assert.equal(new Set(Data.LEGENDS.map((l) => l.name + l.epithet)).size, 6);
  for (const l of Data.LEGENDS) { assert.ok(Object.values(l.stats).every((v) => v >= 80 && v <= 93)); const race = make(Data.RACES.findIndex((r) => r.id === l.races[0]), 3, { legend: l.id }); const h = race.horses[race.legendIdx]; assert.equal(h.name, l.name); assert.equal(h.tag, '伝説'); assert.ok(E.headlines(race)[0].includes(l.name)); }
  let visits = 0;
  for (let i = 0; i < 300; i++) { const race = make(i % 6, i); visits += race.legendIdx >= 0; assert.equal(new Set(race.horses.map((h) => h.name)).size, 8); assert.equal(race.horses.filter((h) => h.legend).length, race.legendIdx >= 0 ? 1 : 0); }
  assert.ok(visits / 50 > 1 && visits / 50 < 2, String(visits / 50));
});

test('実況: 愛馬・ライバル・伝説馬の専用文が、欠けなく組み立てられる', () => {
  const rivals = S.updateRivals([], make(1, 1, { legend: null }), [0, 1, 2, 3, 4, 5, 6, 7]);
  const race = make(4, 1, { legend: 'ogon', rivals, owned: S.raceEntry(horse(), 'k') }); const heads = E.headlines(race); assert.equal(heads.length, 2);
  const own = race.ownedIdx; const legend = race.legendIdx; const rival = race.horses.find((h) => h.rival).idx;
  const say = (ev) => E.commentary(ev, race, () => 0).text;
  const lines = heads.concat(say({ type: 'lead', idx: own, idx2: 0 }), say({ type: 'duel', idx: rival, idx2: own }), say({ type: 'goal', idx: own, idx2: rival, lengths: 1 }), say({ type: 'goal', idx: legend, idx2: own, lengths: 1 }));
  for (const l of lines) assert.ok(!/[{}]|undefined/.test(l), l);
  assert.ok(lines[1].includes('因縁')); assert.ok(lines[3].startsWith('愛馬' + race.horses[own].name)); assert.ok(lines[4].includes('伝説を超えた')); assert.ok(lines[5].includes('伝説は伝説のまま'));
});

/* ---------- パドック ---------- */
test('パドック: 好気配1頭とイレ込み1頭がシードで決まり、差は±0.0024。オッズには含まれない', () => {
  for (let i = 0; i < 40; i++) {
    const race = make(i % 6, i); const hot = race.horses.filter((h) => h.paddock === 'hot'); const tense = race.horses.filter((h) => h.paddock === 'tense');
    assert.equal(hot.length, 1); assert.equal(tense.length, 1); assert.notEqual(hot[0].idx, tense[0].idx);
    assert.equal(hot[0].paddockDelta, 0.0024); assert.equal(tense[0].paddockDelta, -0.0024); assert.equal(race.horses.filter((h) => h.paddockDelta).length, 2);
    assert.deepEqual(make(i % 6, i), race);
  }
  const race = make(2, 5); const none = make(2, 5); none.horses.forEach((h) => { delete h.paddockDelta; });
  assert.deepEqual(E.calculateOdds(race, { samples: 40 }), E.calculateOdds(none, { samples: 40 })); assert.deepEqual(E.rideOdds(race, 0, { samples: 40 }), E.rideOdds(none, 0, { samples: 40 }));
  const hot = race.horses.find((h) => h.paddock === 'hot').idx; const base = (r) => E.createSim(r, { seed: 1 }).runners[hot].base;
  assert.ok(base(race) > base(none) && base(race) / base(none) < 1.003, '実際のレースにはわずかに効く');
});

test('互換: v2 を指定しない出走表には Ver 2.0 の要素が入らない', () => {
  const race = E.generateRace({ raceIndex: 5, seed: 1, samples: 20 });
  assert.equal(race.wind, '無風'); assert.equal(race.ownedIdx, -1); assert.equal(race.legendIdx, -1); assert.ok(race.horses.every((h) => !h.tag && !h.paddock)); assert.deepEqual(E.headlines(race), []);
});

/* ---------- Ver 2.0 レビュー指摘の回帰テスト ---------- */
test('馬名の予約: スカウト・配合とも、ライバル・伝説馬・殿堂馬と同じ名前にならず、変わるのは名前だけ', () => {
  let renamed = 0;
  for (let i = 0; i < 200; i++) {
    const free = S.scout(1, i); const reserved = free.map((c) => c.horse.name); const list = S.scout(1, i, reserved);
    assert.deepEqual(list, S.scout(1, i, reserved)); assert.equal(new Set(reserved.concat(list.map((c) => c.horse.name))).size, 6);
    list.forEach((c, k) => { checkHorse(c.horse); assert.deepEqual(Object.assign(copy(c), { horse: Object.assign({}, c.horse, { name: '' }) }), Object.assign(copy(free[k]), { horse: Object.assign({}, free[k].horse, { name: '' }) })); });
    const parent = free[1].horse; const sire = S.partners(1, i)[0]; const foal = S.breed(parent, sire, 1, i); const other = S.breed(parent, sire, 1, i, [foal.name]);
    assert.ok(![foal.name, parent.name].includes(other.name)); checkHorse(other); renamed++; assert.deepEqual(Object.assign({}, other, { name: '' }), Object.assign({}, foal, { name: '' }));
    const head = Data.NAME_HEADS.find((x) => parent.name.startsWith(x)); assert.ok(other.name.startsWith(head), '冠名は受け継ぐ');
  }
  assert.equal(renamed, 200); assert.deepEqual(S.scout(1, 60, ['ムカンケイ']), S.scout(1, 60), '衝突しなければ従来どおり');
});

test('同名のセーブが残っていても、出走表に同じ名前は並ばず、愛馬・伝説馬の着順がライバルに付かない', () => {
  for (let i = 0; i < 30; i++) {
    const race = make(4, i, { legend: null }); const [a, b] = S.updateRivals([], race, [0, 1, 2, 3, 4, 5, 6, 7]).map((r) => Object.assign(r, { best: 2000, age: 5, apt: { turf: 'A', dirt: 'A', heavy: 'A' } }));
    const own = S.raceEntry(horse({ name: a.name }), 'k');
    const x = make(4, i, { rivals: [a, Object.assign(copy(b), { name: 'オウゴンノアサ' }), b, copy(b)], owned: own, legend: 'ogon', reserved: [a.name, b.name] });
    assert.equal(new Set(x.horses.map((h) => h.name)).size, 8); assert.equal(x.horses[x.ownedIdx].name, a.name); assert.deepEqual(x.horses.filter((h) => h.rival).map((h) => h.name), [b.name]);
    const order = [x.ownedIdx].concat(x.horses.map((h) => h.idx).filter((k) => k !== x.ownedIdx)); const next = S.updateRivals([a, b], x, order);
    assert.deepEqual(next.find((r) => r.name === a.name), a, '愛馬の1着は同名ライバルの成績にならない');
  }
  const y = make(5, 1, { legend: 'ogon', owned: S.raceEntry(horse({ name: 'オウゴンノアサ' }), 'k') }); assert.equal(y.legendIdx, -1); assert.equal(new Set(y.horses.map((h) => h.name)).size, 8);
});

test('情報文: パドックや出走馬の情報が欠けていても例外にならず、無難な文を返す。人気は渡された順位に従う', () => {
  const legacy = E.generateRace({ raceIndex: 0, seed: 1, samples: 20 }); const kinds = new Set(Data.EVENTS.flatMap((e) => e.choices.map((c) => c.effect.clue).filter(Boolean)));
  for (const clue of kinds) for (const race of [legacy, Object.assign({}, legacy, { horses: [] }), Object.assign({}, legacy, { horses: legacy.horses.slice(0, 1) })]) { const t = S.clueText(clue, race); assert.ok(t.length > 5 && !/undefined|NaN/.test(t), clue + ' ' + t); }
  for (const clue of ['hot', 'hotPair', 'tensePair', 'dark']) assert.equal(S.clueText(clue, legacy), '特別な気配はつかめなかった');
  const race = make(0, 1); const pop = race.horses.map((h) => 9 - h.popularity); const last = race.horses.find((h) => h.popularity === 8);
  assert.ok(S.clueText('fav', race, pop).startsWith('1番人気' + last.number + '番' + last.name)); assert.ok(!S.clueText('fav', race).includes(last.name));
});

test('保存データの検証: 文字列であるべき項目にオブジェクトが入っていても例外にならない', () => {
  const evil = { toString: null }; const good = Object.assign(copy(horse()), { best: 2000, title: 'derby' });
  assert.equal(S.sanitizeRivals([good]).length, 1); for (const k of ['title', 'coat', 'skill', 'name', 'style', 'sex']) assert.deepEqual(S.sanitizeRivals([Object.assign({}, good, { [k]: evil })]), [], k);
  assert.equal(S.sanitizeEvent({ key: 'k', id: evil, resolved: true, choiceIdx: 0 }, 'k'), null); assert.equal(S.sanitizeEvent({ key: evil, id: 'memo' }, 'k'), null);
});

test('騎乗中断の愛馬: 出走数と疲れだけが増え、勝利・3着内・近走・賞金は変わらない', () => {
  const h = horse({ fatigue: 20 }); const form = h.form.slice(); S.afterRace(h, 'k', 1, 0, true);
  assert.deepEqual(h.record, { runs: 1, wins: 0, top3: 0, prize: 0 }); assert.equal(h.fatigue, 50); assert.deepEqual(h.form, form);
});

test('展開予想: 逃げ馬がいないスロー予想で「単騎逃げ濃厚」と言わない', () => {
  const field = (nige, senko) => Array.from({ length: 8 }, (_, i) => ({ style: i < nige ? '逃げ' : i < nige + senko ? '先行' : '差し' }));
  for (let senko = 0; senko <= 8; senko++) assert.ok(!E.predictPace(field(0, senko)).hint.includes('単騎逃げ濃厚'), '先行' + senko);
  assert.equal(E.predictPace(field(0, 2)).hint, '逃げ馬不在。先行勢の出方次第でスローの瞬発力勝負'); assert.equal(E.predictPace(field(0, 2)).id, 'slow');
  assert.ok(E.predictPace(field(1, 2)).hint.includes('単騎逃げ濃厚')); assert.ok(Data.PACES.slow.hint.includes('単騎逃げ濃厚'), '元データは書き換えない');
});
