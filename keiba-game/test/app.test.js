'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const DATA_SRC = fs.readFileSync(path.join(ROOT, 'js/data.js'), 'utf8');
const STABLE_SRC = fs.readFileSync(path.join(ROOT, 'js/stable.js'), 'utf8');
const ENGINE_SRC = fs.readFileSync(path.join(ROOT, 'js/engine.js'), 'utf8');
const RENDERER_SRC = fs.readFileSync(path.join(ROOT, 'js/renderer.js'), 'utf8');
const APP_SRC = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
const KEY = 'g1-dream-derby-v1';

function createStorage(seedObj) {
  const map = new Map();
  if (seedObj) {
    for (const [k, v] of Object.entries(seedObj)) map.set(k, typeof v === 'string' ? v : JSON.stringify(v));
  }
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    clear: () => { map.clear(); }
  };
}

/** vm の大域変数参照は1回ごとに遅い。組み込みを引数で渡し、同じソースを通常の速さで動かす */
const BUILTINS = ['Math', 'Number', 'String', 'Array', 'Object', 'Set', 'Map', 'WeakMap', 'BigInt', 'JSON', 'RegExp', 'Error', 'isNaN', 'isFinite'];
const wrap = (src) => '(function (' + BUILTINS.join(', ') + ') {' + src + '\n})(' + BUILTINS.join(', ') + ');';

function createHarness(storage, opts) {
  const o = opts || {};
  const els = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  const rafQueue = new Map();
  let nextRaf = 1;
  let now = 0;

  function makeClassList() {
    const set = new Set();
    return {
      add: (...cs) => cs.forEach((c) => c && set.add(c)),
      remove: (...cs) => cs.forEach((c) => set.delete(c)),
      contains: (c) => set.has(c),
      toggle: (c, force) => {
        const on = force === undefined ? !set.has(c) : !!force;
        if (on) set.add(c); else set.delete(c);
        return on;
      }
    };
  }

  function makeEl(id, tagName) {
    const listeners = new Map();
    const el = {
      id: id || '',
      tagName: (tagName || 'DIV').toUpperCase(),
      hidden: false,
      disabled: false,
      open: false,
      value: '',
      textContent: '',
      innerHTML: '',
      className: '',
      scrollTop: 0,
      clientWidth: 0,
      clientHeight: 0,
      dataset: {},
      style: { setProperty: () => {} },
      classList: makeClassList(),
      attrs: {},
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return this.attrs[k] || null; },
      removeAttribute(k) { delete this.attrs[k]; },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      dispatch(type, ev) {
        for (const fn of listeners.get(type) || []) fn(ev || { target: this, preventDefault: () => {} });
      },
      click() { this.dispatch('click', { target: this, detail: 1, preventDefault: () => {} }); },
      focus() { doc.activeElement = this; },
      blur() { if (doc.activeElement === this) doc.activeElement = body; },
      showModal() { this.open = true; },
      close() { this.open = false; },
      scrollIntoView() {},
      querySelector() { return stubBtn; },
      querySelectorAll() { return []; },
      closest() { return null; }
    };
    return el;
  }

  const stubBtn = makeEl('', 'BUTTON');
  const body = makeEl('body', 'BODY');
  const getEl = (id) => {
    if (!els.has(id)) els.set(id, makeEl(id, id.startsWith('dlg-') ? 'DIALOG' : id.startsWith('btn-') ? 'BUTTON' : 'DIV'));
    return els.get(id);
  };

  const doc = {
    readyState: 'complete',
    body,
    activeElement: body,
    getElementById: getEl,
    querySelector: (sel) => {
      if (sel === 'dialog[open]') {
        for (const el of els.values()) if (el.tagName === 'DIALOG' && el.open) return el;
        return null;
      }
      if (sel.startsWith('[data-cam=')) return stubBtn;
      if (sel.startsWith('[data-cmd=')) return stubBtn;
      if (sel === '.pad-whip') return stubBtn;
      return null;
    },
    querySelectorAll: () => [],
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    dispatch(type, ev) {
      const e = Object.assign({ defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } }, ev);
      for (const fn of docListeners.get(type) || []) fn(e);
      return e;
    }
  };

  const noop = () => {};
  const paddocks = [];
  const audioStub = {
    unlock: noop, setMuted: (m) => !!m, isMuted: () => false, isAvailable: () => false,
    fanfare: noop, stopFanfare: noop, gate: noop, hoofbeats: noop, setCrowd: noop, setRain: noop,
    skill: noop, whip: noop, overheat: noop, shutter: noop, payout: noop, bigWin: noop, lose: noop,
    trophy: noop, click: noop, stamp: noop, error: noop, hush: noop
  };
  const rendererStub = {
    create: () => ({ reset: noop, draw: noop, resize: noop, destroy: noop }),
    createPaddock: () => { const p = { start: noop, mark: noop, destroyed: false, destroy() { p.destroyed = true; } }; paddocks.push(p); return p; },
    drawPortrait: noop,
    drawHorse: noop
  };

  const ctx = {
    console,
    Math,
    Date,
    Number,
    String,
    Array,
    Object,
    Set,
    Map,
    WeakMap,
    BigInt,
    JSON,
    RegExp,
    Error,
    isNaN,
    isFinite,
    parseInt,
    parseFloat,
    performance: { now: () => now },
    localStorage: storage,
    document: doc,
    scrollTo: noop,
    setTimeout: (fn) => 0,
    clearTimeout: noop,
    requestAnimationFrame: (fn) => { const id = nextRaf++; rafQueue.set(id, fn); return id; },
    cancelAnimationFrame: (id) => { rafQueue.delete(id); },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    dispatchWindow(type, ev) {
      for (const fn of winListeners.get(type) || []) fn(ev || {});
    },
    KeibaAudio: audioStub,
    KeibaRenderer: rendererStub
  };
  ctx.window = ctx;
  if (o.randomSeed !== undefined) ctx.__fixedRandomSeed = o.randomSeed;
  vm.createContext(ctx);
  vm.runInContext(DATA_SRC, ctx, { filename: 'data.js' });
  vm.runInContext(wrap(STABLE_SRC), ctx, { filename: 'stable.js' });
  vm.runInContext(wrap(ENGINE_SRC), ctx, { filename: 'engine.js' });
  vm.runInContext(APP_SRC, ctx, { filename: 'app.js' });

  function stepRaf(ms) {
    now += ms;
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, fn] of entries) fn(now);
  }

  return { ctx, app: ctx.KeibaApp, E: ctx.KeibaEngine, Data: ctx.KeibaData, doc, getEl, stepRaf, rafQueue, S: ctx.KeibaStable, paddocks };
}

test('ゴール確定フレームで即座に精算・保存され、演出待機中のリロードでも再抽選されない', () => {
  const storage = createStorage({
    [KEY]: { v: 1, rev: 1, bankroll: 10000, peak: 10000, season: 1, raceIndex: 0, raceSeed: 1200, muted: false, seenHelp: true, activeRace: null }
  });
  const h = createHarness(storage);
  h.app.setType('win');
  h.app.togglePick(0);
  h.app.ui.stake = 500;
  h.app.addTicket();
  h.app.startRace();

  const run = h.app.getRun();
  assert.ok(run);
  // ゲート演出を飛ばして発走後へ
  run.stage = 'run';
  run.t = 6.1;
  // 発走時点では activeRace が保存されている
  const midSave = JSON.parse(storage.getItem(KEY));
  assert.ok(midSave.activeRace);
  assert.equal(midSave.bankroll, 9500);

  // シミュレーションをゴール直前まで進めて1フレームだけ rAF でゴールさせる
  while (!run.sim.finished) run.sim.step(0.05);
  h.stepRaf(16);

  // 結果ダイアログ前の1.7〜3秒演出中でも、保存データは確定済み（activeRace === null）
  assert.equal(h.app.getPhase(), 'racing');
  assert.ok(run.outcome);
  const committed = JSON.parse(storage.getItem(KEY));
  assert.equal(committed.activeRace, null);
  assert.equal(committed.raceIndex, 1);
  assert.equal(committed.stats.races, 1);

  // このタイミングでリロードしても再実行されず、確定済み残高・進行度を保持する
  const h2 = createHarness(storage);
  assert.equal(h2.app.getPhase(), 'card');
  assert.equal(h2.app.getState().raceIndex, 1);
  assert.equal(h2.app.getState().bankroll, committed.bankroll);
  assert.equal(h2.app.getState().activeRace, null);
});

test('騎乗中断リロードは馬券無効（払戻0・銀トロフィーなし）で確定する（Astra再現条件）', () => {
  const raceIndex = 0;
  const raceSeed = 1200;
  const runSeed = 100038;
  const storage = createStorage({
    [KEY]: {
      v: 1, rev: 1, bankroll: 9900, peak: 10000, season: 1, raceIndex, raceSeed,
      muted: false, seenHelp: true,
      activeRace: {
        raceIndex, raceSeed, runSeed, ride: 1, // 2番馬に騎乗
        tickets: [{ type: 'win', picks: [4], stake: 100 }], // 5番馬の単勝100円
        staked: 100
      }
    }
  });
  const h = createHarness(storage);
  assert.equal(h.app.getPhase(), 'result');
  const st = h.app.getState();
  assert.equal(st.bankroll, 9900);
  assert.equal(st.stats.paid, 0);
  assert.equal(st.stats.hitRaces, 0);
  assert.equal(st.stats.prize, 0);
  assert.equal(st.stats.rides, 1);
  assert.equal(st.stats.rideWins, 0);
  assert.equal(Object.keys(st.trophies).length, 0);
  assert.equal(st.activeRace, null);
  const dlgHtml = h.getEl('dlg-result').innerHTML;
  assert.ok(dlgHtml.includes('騎乗中断のため無効'), dlgHtml);
  assert.ok(dlgHtml.includes('無効'), dlgHtml);
});

test('観戦モードの中断リロードは同一runSeedで再開し、同じ着順・払戻になる', () => {
  const E = require('../js/engine.js');
  const race = E.generateRace({ raceIndex: 0, seed: 1200 });
  const runSeed = 77777;
  const expected = E.simulateRace(race, { seed: runSeed });
  const winner = expected.order[0];
  const expectedPayout = E.payoutFor(200, E.getOdds(race.odds, 'win', [winner]));

  const storage = createStorage({
    [KEY]: {
      v: 1, rev: 1, bankroll: 9800, peak: 10000, season: 1, raceIndex: 0, raceSeed: 1200,
      muted: false, seenHelp: true,
      activeRace: {
        raceIndex: 0, raceSeed: 1200, runSeed, ride: -1,
        tickets: [{ type: 'win', picks: [winner], stake: 200 }],
        staked: 200
      }
    }
  });
  const h = createHarness(storage);
  assert.equal(h.app.getPhase(), 'racing');
  assert.equal(h.getEl('banner').hidden, false);
  h.app.skipRace();
  assert.equal(h.app.getPhase(), 'result');
  assert.equal(h.app.getState().bankroll, 9800 + expectedPayout);
  assert.equal(h.app.getState().stats.paid, expectedPayout);
});

test('複数タブ: 古いタブの操作で新しいセーブデータが巻き戻らない', () => {
  const storage = createStorage({
    [KEY]: { v: 1, rev: 1, bankroll: 10000, peak: 10000, season: 1, raceIndex: 0, raceSeed: 1200, muted: false, seenHelp: true, activeRace: null }
  });
  const tabA = createHarness(storage);
  const tabB = createHarness(storage);
  // タブBを開いただけではタブAの rev は上がらない
  assert.equal(JSON.parse(storage.getItem(KEY)).rev, 1);

  // タブAで発走して精算する（rev が進む）
  tabA.app.setType('win');
  tabA.app.togglePick(0);
  tabA.app.ui.stake = 100;
  tabA.app.addTicket();
  tabA.app.startRace();
  tabA.app.skipRace();
  const afterA = JSON.parse(storage.getItem(KEY));
  assert.equal(afterA.raceIndex, 1);
  assert.ok(afterA.rev > 1);

  // 古いタブBで音声ボタンを押しても上書きせず、再読み込みバナーを出す
  tabB.getEl('btn-mute').click();
  const afterB = JSON.parse(storage.getItem(KEY));
  assert.equal(afterB.rev, afterA.rev);
  assert.equal(afterB.bankroll, afterA.bankroll);
  assert.equal(afterB.raceIndex, afterA.raceIndex);
  assert.equal(tabB.getEl('banner').hidden, false);
  assert.ok(tabB.getEl('banner-text').textContent.includes('別のタブ'));

  // タブBからの発走や買い目追加も拒否される
  tabB.app.startRace();
  assert.equal(tabB.app.getPhase(), 'card');
  assert.equal(JSON.parse(storage.getItem(KEY)).rev, afterA.rev);
});

test('騎乗中のSpace: data-cmd 以外のボタンにフォーカス中はムチを打たない', () => {
  const storage = createStorage({
    [KEY]: { v: 1, rev: 1, bankroll: 10000, peak: 10000, season: 1, raceIndex: 0, raceSeed: 1200, muted: false, seenHelp: true, activeRace: null }
  });
  const h = createHarness(storage);
  h.app.ui.mode = 'ride';
  h.app.ui.rideIdx = 0;
  h.app.startRace();
  const run = h.app.getRun();
  run.stage = 'run';
  run.t = 6.1;
  // 残り600m以内まで進める
  const me = run.sim.runners[0];
  while (h.app.getRace().distance - me.dist > 400) run.sim.step(0.1);

  // ミュートボタンにフォーカスがある状態でのSpaceはムチにならない
  const muteBtn = h.getEl('btn-mute');
  muteBtn.focus();
  h.doc.dispatch('keydown', { key: ' ', ctrlKey: false, metaKey: false, altKey: false, repeat: false });
  assert.equal(me.whips, 0);

  // フォーカスが外れた状態でのSpaceはムチが発動する
  h.doc.activeElement = h.doc.body;
  h.doc.dispatch('keydown', { key: ' ', ctrlKey: false, metaKey: false, altKey: false, repeat: false });
  assert.equal(me.whips, 1);
});

test('写真判定: still:true かつ nose基準配置で5番と6番の鼻先順が着順と一致する（Astra再現条件）', () => {
  const mockCtx = {
    canvas: { width: 100, height: 100 },
    save() {}, restore() {}, translate() {}, scale() {}, rotate() {}, setTransform() {},
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, bezierCurveTo() {}, quadraticCurveTo() {}, arc() {}, arcTo() {}, ellipse() {}, rect() {},
    fill() {}, stroke() {}, fillRect() {}, fillText() {},
    createLinearGradient: () => ({ addColorStop() {} }),
    set fillStyle(v) {}, get fillStyle() { return ''; },
    set strokeStyle(v) {}, get strokeStyle() { return ''; },
    set lineWidth(v) {}, set lineCap(v) {}, set lineJoin(v) {}, set globalAlpha(v) {},
    set font(v) {}, set textAlign(v) {}, set textBaseline(v) {}
  };
  const win = {
    document: {},
    devicePixelRatio: 1
  };
  win.window = win;
  vm.createContext(win);
  vm.runInContext(DATA_SRC, win);
  vm.runInContext(ENGINE_SRC, win);
  vm.runInContext(RENDERER_SRC, win);

  const race = win.KeibaEngine.generateRace({ raceIndex: 0, seed: 1200 });
  const sim = win.KeibaEngine.createSim(race, { seed: 27 });
  sim.runToEnd();
  const snap = sim.finishSnapshot();
  const res = sim.result();
  assert.equal(snap.winner, res.order[0]);
  assert.ok(snap.runners[4].dist > snap.runners[5].dist, '5番が6番より先着していること');

  // drawHorse の鼻先位置を記録して still:true で首振りによる逆転が起きないことを確認
  function maxNoseX(dist, phase, horse, L, still) {
    let maxX = -Infinity;
    const tx = { stack: [], m: [1, 0, 0, 1, 0, 0] };
    const apply = (x, y) => tx.m[0] * x + tx.m[2] * y + tx.m[4];
    const mult = (a, b, c, d, e, f) => {
      const [m0, m1, m2, m3, m4, m5] = tx.m;
      tx.m = [m0 * a + m2 * b, m1 * a + m3 * b, m0 * c + m2 * d, m1 * c + m3 * d, m0 * e + m2 * f + m4, m1 * e + m3 * f + m5];
    };
    const rec = Object.assign({}, mockCtx, {
      save() { tx.stack.push(tx.m.slice()); },
      restore() { tx.m = tx.stack.pop(); },
      translate(x, y) { mult(1, 0, 0, 1, x, y); },
      scale(sx, sy) { mult(sx, 0, 0, sy, 0, 0); },
      rotate(r) { const cs = Math.cos(r); const sn = Math.sin(r); mult(cs, sn, -sn, cs, 0, 0); },
      bezierCurveTo(x1, y1, x2, y2, x, y) {
        const px = apply(x, y);
        if (px > maxX) maxX = px;
      }
    });
    const ppm = 20;
    const x = dist * ppm;
    const cx = x - L * (still ? 0.508 : 0.5);
    win.KeibaRenderer.drawHorse(rec, cx, 100, L, phase, horse, { run: 1, whip: 0, tilt: 0, still });
    return maxX;
  }

  const L = 55;
  const n5 = maxNoseX(snap.runners[4].dist, snap.runners[4].dist / 8.2 + 4 * 0.31, race.horses[4], L, true);
  const n6 = maxNoseX(snap.runners[5].dist, snap.runners[5].dist / 8.2 + 5 * 0.31, race.horses[5], L, true);
  assert.ok(n5 > n6, 'still:true では5番の鼻先(' + n5.toFixed(2) + ')が6番(' + n6.toFixed(2) + ')より前');
  const expectedDiff = (snap.runners[4].dist - snap.runners[5].dist) * 20;
  assert.ok(Math.abs((n5 - n6) - expectedDiff) < 0.01, '鼻先の差が実距離差と一致: ' + (n5 - n6).toFixed(3) + ' vs ' + expectedDiff.toFixed(3));
});

/* ================================================================== *
 * Ver 2.0
 * ================================================================== */
const plain = (v) => JSON.parse(JSON.stringify(v));
const saved = (storage) => JSON.parse(storage.getItem(KEY));
const v2Save = (extra) => ({ [KEY]: Object.assign({ v: 1, rev: 5, bankroll: 20000, peak: 20000, season: 1, raceIndex: 0, raceSeed: 1200, muted: false, seenHelp: true, activeRace: null }, extra) });
/** 条件に合うできごとが出るレースのシードを探す */
function seedForEvent(h, ok, base) {
  for (let seed = 1; seed < 4000; seed++) {
    const ev = h.S.rollEvent(Object.assign({ season: 1, raceIndex: 0, raceSeed: seed, owned: null }, base));
    if (ok(h.Data.EVENTS.find((e) => e.id === ev.id))) return seed;
  }
  throw new Error('該当するできごとがありません');
}
/** 観戦で愛馬の着順が条件を満たす runSeed を探す（実際のレースと同じ出走表を使う） */
function seedForRank(h, ok, ride) {
  for (let seed = 1; seed < 600; seed++) {
    const race = h.app.getRace(); const sim = h.E.createSim(race, { seed, playerIdx: ride ? race.ownedIdx : -1 });
    if (ok(sim.runToEnd().order.indexOf(race.ownedIdx) + 1)) return seed;
  }
  throw new Error('該当する着順がありません');
}

test('v1→v2移行: 残高・成績・トロフィー・revを保ち、開いただけでは書き込まない', () => {
  const v1 = {
    v: 1, rev: 42, bankroll: 34500, peak: 60000, season: 3, raceIndex: 2, raceSeed: 777, muted: true, seenHelp: true, activeRace: null,
    stats: { races: 14, betRaces: 12, hitRaces: 5, staked: 9000, paid: 12000, best: 4400, bestLabel: '皐月賞 単勝 8.8倍', rides: 4, rideWins: 1, ridePlaces: 2, prize: 5200, bailouts: 1 },
    seasonStats: { start: 20000, staked: 1000, paid: 3000, prize: 0, hits: 1, wins: 0, bailoutAmount: 0 },
    trophies: { satsuki: { gold: 1, silver: 2 } }
  };
  const storage = createStorage({ [KEY]: v1 }); const h = createHarness(storage); const st = plain(h.app.getState());
  for (const k of ['rev', 'bankroll', 'peak', 'season', 'raceIndex', 'raceSeed', 'muted', 'seenHelp', 'trophies']) assert.deepEqual(st[k], v1[k], k);
  for (const k in v1.stats) assert.equal(st.stats[k], v1.stats[k], k);
  for (const k in v1.seasonStats) assert.equal(st.seasonStats[k], v1.seasonStats[k], k);
  assert.equal(st.v, 2); assert.equal(st.owned, null); assert.deepEqual(st.hallOfFame, []); assert.deepEqual(st.rivals, []); assert.equal(st.stats.legendWins, 0);
  assert.deepEqual(saved(storage), v1, '読み込みだけでは保存しない');
  h.getEl('btn-mute').click();
  assert.equal(saved(storage).v, 2); assert.equal(saved(storage).rev, 43); assert.equal(saved(storage).bankroll, 34500);
  assert.equal(plain(createHarness(createStorage({ [KEY]: Object.assign({}, v1, { v: 3 }) })).app.getState()).bankroll, 10000, '未知の版は読まない');
});

test('v1で発走済みのレースは、v1と同じ出走表のまま再開する', () => {
  const active = { raceIndex: 0, raceSeed: 1200, runSeed: 9, ride: -1, tickets: [], staked: 0 };
  const h = createHarness(createStorage(v2Save({ activeRace: active })));
  const legacy = require('../js/engine.js').generateRace({ raceIndex: 0, seed: 1200 });
  assert.deepEqual(plain(h.app.getRace()), plain(legacy)); assert.equal(h.app.getState().activeRace.gen, 1);
});

test('愛馬: 購入・調教・出走が保存され、再読み込みしても二重調教できず出走表も一致する', () => {
  const storage = createStorage(v2Save()); const h = createHarness(storage);
  assert.equal(h.app.buyHorse(1), true);
  let st = plain(h.app.getState());
  assert.equal(st.bankroll, 17000); assert.equal(st.ownedEntered, true); assert.equal(h.app.getRace().horses.filter((x) => x.owned).length, 1);
  assert.equal(h.app.buyHorse(2), false, '2頭目は持てない'); assert.equal(h.app.getState().bankroll, 17000);
  assert.equal(h.app.trainHorse('wood'), true);
  st = plain(h.app.getState()); assert.deepEqual(saved(storage), st);

  const h2 = createHarness(storage);
  assert.deepEqual(plain(h2.app.getState()), st); assert.deepEqual(plain(h2.app.getRace()), plain(h.app.getRace()));
  assert.equal(h2.app.trainHorse('slope'), false); assert.deepEqual(plain(h2.app.getState()), st);
});

test('愛馬: 出否を切り替えると出走表が変わり、買い目は白紙に戻る。所持金は減らない', () => {
  const h = createHarness(createStorage(v2Save())); h.app.buyHorse(0);
  assert.equal(h.app.getState().bankroll, 20000, '預託馬は無料');
  h.app.togglePick(0); h.app.addTicket(); assert.equal(h.app.ui.tickets.length, 1);
  assert.equal(h.app.setEntered(false), true);
  assert.equal(h.app.ui.tickets.length, 0); assert.equal(h.app.getRace().ownedIdx, -1); assert.equal(h.getEl('banner').hidden, false);
  assert.ok(!h.getEl('entries').innerHTML.includes('★愛馬'));
  h.app.setEntered(true); assert.ok(h.getEl('entries').innerHTML.includes('★愛馬')); assert.equal(h.app.getState().bankroll, 20000);
});

test('購入: 馬券1点分を残せない買い物と、買い目に入れた分の二重使いを拒否', () => {
  const poor = createHarness(createStorage(v2Save({ bankroll: 3000, peak: 10000 })));
  assert.equal(poor.app.buyHorse(1), false); assert.equal(poor.app.getState().bankroll, 3000); assert.equal(poor.app.buyHorse(0), true);
  const h = createHarness(createStorage(v2Save({ bankroll: 5500 })));
  h.app.togglePick(0); h.app.ui.stake = 1000; h.app.addTicket(); assert.equal(h.app.buyHorse(2), false); assert.equal(h.app.getState().owned, null);
});

test('愛馬: 3着以内で馬主賞金、騎乗時は馬主賞金＋騎乗賞金の半額', () => {
  for (const ride of [false, true]) for (const slot of [0, 1]) {
    const storage = createStorage(v2Save()); const h = createHarness(storage); h.app.buyHorse(slot);
    const runSeed = seedForRank(h, (r) => r <= 3, ride); const race = h.app.getRace(); const ownIdx = race.ownedIdx; const before = h.app.getState();
    // 騎乗は無操作のまま最後まで走らせる
    storage.setItem(KEY, JSON.stringify(Object.assign(plain(before), { activeRace: null })));
    h.ctx.KeibaEngine.randomSeed = () => runSeed;
    h.app.ui.mode = ride ? 'ride' : 'watch'; h.app.ui.rideIdx = ownIdx; h.app.startRace();
    const run = h.app.getRun(); run.stage = 'run'; run.sim.runToEnd(); h.stepRaf(16);
    const rank = run.outcome.res.order.indexOf(ownIdx) + 1; const base = race.info.prize[rank - 1]; const owner = slot === 0 ? base / 2 : base;
    assert.ok(rank <= 3); const st = plain(h.app.getState());
    assert.equal(st.bankroll, before.bankroll + owner + (ride ? base / 2 : 0), 'ride=' + ride + ' slot=' + slot);
    assert.equal(st.stats.ownerPrize, owner); assert.equal(st.stats.prize, ride ? base / 2 : 0);
    assert.equal(st.owned.record.runs, 1); assert.equal(st.owned.record.prize, owner); assert.equal(st.owned.form[2], rank);
    assert.equal(st.rivals.some((r) => r.name === st.owned.name), false); assert.equal(saved(storage).raceIndex, 1);
  }
});

test('愛馬: 騎乗中断は賞金なしで出走だけが記録され、観戦の中断は同じ出走表・着順で再開する', () => {
  const make = (mode) => {
    const storage = createStorage(v2Save({ raceIndex: 2, rivals: [] })); const h = createHarness(storage); h.app.buyHorse(1); h.app.trainHorse('gate');
    h.app.ui.mode = mode; h.app.ui.rideIdx = h.app.getRace().ownedIdx; h.app.startRace(); return { storage, h };
  };
  const a = make('ride'); const cut = createHarness(a.storage); const st = cut.app.getState();
  assert.equal(cut.app.getPhase(), 'result'); assert.equal(st.bankroll, 17000); assert.equal(st.stats.ownerPrize, 0); assert.equal(st.owned.record.runs, 1); assert.equal(st.stats.legendWins, 0);
  const b = make('watch'); const again = createHarness(b.storage);
  assert.deepEqual(plain(again.app.getRace()), plain(b.h.app.getRace()));
  b.h.app.skipRace(); again.app.skipRace();
  assert.deepEqual(plain(again.app.getRun().outcome.res.order), plain(b.h.app.getRun().outcome.res.order));
  assert.equal(again.app.getState().bankroll, b.h.app.getState().bankroll);
});

test('シーズン終了: 有馬記念のあと愛馬は殿堂入りし、翌季の配合に使える', () => {
  const storage = createStorage(v2Save()); const first = createHarness(storage); first.app.buyHorse(1);
  storage.setItem(KEY, JSON.stringify(Object.assign(saved(storage), { raceIndex: 5 })));
  const h = createHarness(storage); const name = h.app.getState().owned.name; const cash = h.app.getState().bankroll; assert.ok(cash >= 2100);
  h.app.startRace(); h.app.skipRace();
  let st = plain(h.app.getState());
  assert.equal(st.season, 2); assert.equal(st.raceIndex, 0); assert.equal(st.owned, null); assert.equal(st.hallOfFame.length, 1); assert.equal(st.hallOfFame[0].name, name);
  assert.ok(st.rivals.length <= 1);
  h.app.nextRace();
  const sire = h.S.partners(st.season, st.raceSeed)[0]; const before = st.bankroll;
  assert.equal(h.app.breedHorse(0, 'nobody'), false); assert.equal(h.app.breedHorse(0, sire.id), true);
  st = plain(h.app.getState()); assert.equal(st.owned.origin, 'bred'); assert.equal(st.bankroll, before - 2000); assert.deepEqual(saved(storage), st);
});

test('引退: 1戦以上すれば途中でも引退できる', () => {
  const storage = createStorage(v2Save()); const h = createHarness(storage); h.app.buyHorse(0);
  assert.equal(h.app.retireHorse(), false); h.app.startRace(); h.app.skipRace(); h.app.nextRace();
  assert.equal(h.app.retireHorse(), true); assert.equal(h.app.getState().owned, null); assert.equal(saved(storage).hallOfFame.length, 1);
});

test('できごと: 選択は1回だけ。再読み込みしても選び直し・二重取りできず、購入後に再読み込みしても抽選は変わらない', () => {
  const probe = createHarness(createStorage(v2Save()));
  const raceSeed = seedForEvent(probe, (e) => e.id === 'memo'); const storage = createStorage(v2Save({ raceSeed })); const h = createHarness(storage);
  assert.equal(h.app.getState().eventState.id, 'memo');
  h.app.buyHorse(0); assert.equal(createHarness(storage).app.getState().eventState.id, 'memo', '馬を買っても引き直しにならない');
  assert.equal(h.app.chooseEvent(9), false); assert.equal(h.app.chooseEvent(0), true);
  const st = plain(h.app.getState()); assert.equal(st.bankroll, 19500); assert.equal(st.eventState.resolved, true);
  const hot = h.app.getRace().horses.find((x) => x.paddock === 'hot'); assert.ok(st.eventState.summary.includes(hot.number + '番' + hot.name));
  assert.ok(!/0\.00|paddock|delta/i.test(st.eventState.summary));
  assert.equal(h.app.chooseEvent(1), false);
  const h2 = createHarness(storage); assert.deepEqual(plain(h2.app.getState().eventState), st.eventState);
  assert.equal(h2.app.chooseEvent(0), false); assert.equal(h2.app.chooseEvent(1), false); assert.equal(h2.app.getState().bankroll, 19500);
});

test('複数タブ: 古いタブの厩舎・できごと操作は保存データを変えない', () => {
  const storage = createStorage(v2Save()); const a = createHarness(storage); const actions = (h) => [
    () => h.app.buyHorse(0), () => h.app.trainHorse('wood'), () => h.app.setEntered(false), () => h.app.chooseEvent(1), () => h.app.retireHorse(), () => h.app.breedHorse(0, 'hayate')];
  const tabs = actions(a).map(() => createHarness(storage));
  a.app.buyHorse(1); const after = storage.getItem(KEY);
  tabs.forEach((t, i) => {
    const mem = plain(t.app.getState()); assert.equal(actions(t)[i](), false, '操作' + i);
    assert.equal(storage.getItem(KEY), after); assert.deepEqual(plain(t.app.getState()), mem); assert.equal(t.getEl('banner').hidden, false);
  });
});

test('壊れたv2データ: 不正な愛馬・殿堂・ライバル・できごとだけを捨て、残高は保つ', () => {
  const evil = '<img src=x onerror=alert(1)>';
  const src = createHarness(createStorage(v2Save())); src.app.buyHorse(1); const good = plain(src.app.getState().owned);
  const load = (x) => plain(createHarness(createStorage(v2Save(Object.assign({ v: 2 }, x)))).app.getState());
  assert.deepEqual(load({ owned: good }).owned, good);
  for (const bad of [{ name: evil }, { stats: Object.assign({}, good.stats, { speed: 150 }) }, { skill: 'godmode' }, { fatigue: -5 }, { coat: 'gold' }, { form: [1] }]) {
    const st = load({ owned: Object.assign({}, good, bad), ownedEntered: true }); assert.equal(st.owned, null, JSON.stringify(bad)); assert.equal(st.ownedEntered, false); assert.equal(st.bankroll, 20000);
  }
  const st = load({ rivals: [{ name: evil }, 3], hallOfFame: [null, { name: evil }], eventState: { key: '1:0:1200', id: evil }, trainedRaceKey: evil });
  assert.deepEqual(st.rivals, []); assert.deepEqual(st.hallOfFame, []); assert.equal(st.trainedRaceKey, ''); assert.ok(!JSON.stringify(st).includes('<img'));
});

test('パドック: 注目馬は印だけに反映され、閉じる・開き直すと前の描画は必ず破棄される', () => {
  const storage = createStorage(v2Save()); const h = createHarness(storage); const before = storage.getItem(KEY);
  h.app.openPaddock(); h.app.openPaddock(); assert.deepEqual(h.paddocks.map((p) => p.destroyed), [true, false]);
  h.app.toggleMark(3); assert.deepEqual(plain(h.app.ui.marks), [h.app.getRace().horses[3].name]); assert.ok(h.getEl('bet-picks').innerHTML.includes('eye-dot'));
  h.app.toggleMark(3); assert.deepEqual(plain(h.app.ui.marks), []);
  h.app.closePaddock(); assert.equal(h.paddocks[1].destroyed, true); assert.equal(h.getEl('dlg-paddock').open, false);
  assert.equal(storage.getItem(KEY), before);
  h.app.openPaddock(); h.getEl('dlg-paddock').dispatch('close'); assert.equal(h.paddocks[2].destroyed, true, 'Escで閉じても破棄');
  h.app.startRace(); h.app.openPaddock(); assert.equal(h.paddocks.length, 3, 'レース中は開かない');
});

test('画面: 新聞の列は9つのまま、index.html に必要なIDと読み込み順が揃っている', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.equal(html.match(/<th scope="col">/g).length, 9); assert.equal(html.match(/class="gauge"/g).length, 2); assert.ok(!/type="module"/.test(html));
  assert.deepEqual([...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]), ['js/data.js', 'js/stable.js', 'js/engine.js', 'js/audio.js', 'js/renderer.js', 'js/app.js']);
  const has = new Set([...(html + APP_SRC).matchAll(/ id="([\w-]+)"/g)].map((m) => m[1]));
  for (const m of APP_SRC.matchAll(/\$\('([\w-]+)'\)/g)) assert.ok(has.has(m[1]), m[1]);
  const h = createHarness(createStorage(v2Save())); h.app.buyHorse(0);
  assert.equal(h.getEl('entries').innerHTML.split('</tr>')[0].match(/<td/g).length, 9);
});

/* ================================================================== *
 * Ver 2.0 レビュー指摘の回帰テスト
 * ================================================================== */
const quota = (storage) => { const { setItem } = storage; storage.setItem = () => { throw new Error('QuotaExceededError'); }; return () => { storage.setItem = setItem; }; };
const banner = (h) => (h.getEl('banner').hidden ? '' : h.getEl('banner-text').textContent);
const playOut = (h) => { h.app.startRace(); h.app.skipRace(); };

test('M1 初期化: 遊んだあとでも保存され、古いタブ扱いにならず、再読み込みしても初期状態のまま', () => {
  const storage = createStorage(v2Save()); const h = createHarness(storage);
  h.app.buyHorse(1); playOut(h); h.app.nextRace(); const { rev } = saved(storage); assert.ok(rev > 5);
  h.app.resetAll();
  let st = plain(h.app.getState());
  assert.equal(st.rev, rev + 1); assert.equal(st.bankroll, 10000); assert.equal(st.owned, null); assert.equal(st.raceIndex, 0); assert.equal(st.stats.races, 0);
  assert.equal(banner(h), ''); assert.deepEqual(saved(storage), st); assert.deepEqual(plain(createHarness(storage).app.getState()), st);
  assert.equal(h.app.buyHorse(0), true, '初期化後もそのまま遊べる'); playOut(h); assert.equal(saved(storage).stats.races, 1);
  h.app.nextRace(); st = plain(h.app.getState()); const before = storage.getItem(KEY); quota(storage);
  h.app.resetAll();
  assert.deepEqual(plain(h.app.getState()), st, '書けなければ初期化しない'); assert.equal(storage.getItem(KEY), before); assert.ok(banner(h).includes('初期化できませんでした'));
});

test('M2 同名衝突: Astraの再現手順（皐月賞 seed1/run123 → ダービー seed60 の無料馬 → run7）で名前も戦績も混ざらない', () => {
  const storage = createStorage(v2Save({ v: 2, raceIndex: 1, raceSeed: 1 })); const h = createHarness(storage);
  const seeds = [123, 60, 7]; const real = h.E.randomSeed; h.E.randomSeed = () => (seeds.length ? seeds.shift() : real());
  playOut(h); h.app.nextRace(); let st = plain(h.app.getState());
  assert.equal(st.raceIndex, 2); assert.equal(st.raceSeed, 60);
  const old = h.S.scout(1, 60)[0].horse; assert.ok(st.rivals.some((r) => r.name === old.name), '予約なしなら衝突する組み合わせ');
  assert.equal(h.app.buyHorse(0), true); st = plain(h.app.getState()); const mine = st.owned;
  assert.ok(!st.rivals.some((r) => r.name === mine.name)); assert.deepEqual(Object.assign({}, mine, { name: '' }), Object.assign(plain(old), { name: '' }), '変わるのは名前だけ');
  assert.ok(h.app.getRace().horses.some((x) => x.rival)); assert.equal(new Set(h.app.getRace().horses.map((x) => x.name)).size, 8);
  const { rivals } = st; playOut(h); const race = h.app.getRace(); const order = plain(h.app.getRun().outcome.res.order);
  st = plain(h.app.getState()); assert.equal(st.owned.form[2], order.indexOf(race.ownedIdx) + 1); assert.equal(st.owned.record.runs, 1);
  for (const r of rivals) {
    const now = st.rivals.find((x) => x.name === r.name); if (!now) continue;
    const at = order.findIndex((i) => race.horses[i].rival && race.horses[i].name === r.name);
    assert.deepEqual(now.form, at < 0 ? r.form : r.form.concat(at + 1).slice(-3)); assert.deepEqual(now.stats, r.stats);
  }
  assert.ok(!st.rivals.some((r) => r.name === mine.name));
});

test('M3 保存失敗: 既存セーブがあるのに書けないときは、購入も発走も取り消して画面と保存を一致させる', () => {
  const storage = createStorage(v2Save()); const h = createHarness(storage); const mem = plain(h.app.getState()); const disk = storage.getItem(KEY); const restore = quota(storage);
  assert.equal(h.app.buyHorse(1), false); assert.deepEqual(plain(h.app.getState()), mem); assert.equal(storage.getItem(KEY), disk); assert.equal(banner(h), '保存に失敗したため操作を取り消しました');
  h.app.togglePick(0); h.app.addTicket(); h.app.startRace();
  assert.equal(h.app.getPhase(), 'card'); assert.equal(h.app.getRun(), null); assert.deepEqual(plain(h.app.getState()), mem); assert.equal(h.app.ui.tickets.length, 1, '買い目は残る');
  assert.equal(banner(h), '保存に失敗したため発走できませんでした'); assert.equal(storage.getItem(KEY), disk);
  // プレイ中に getItem / setItem の両方が失敗しても、既存セーブを読んだセッションでは操作を取り消す
  const { getItem } = storage; storage.getItem = () => { throw new Error('SecurityError'); };
  const snap = plain(h.app.getState());
  assert.equal(h.app.buyHorse(1), false); assert.deepEqual(plain(h.app.getState()), snap);
  h.app.startRace(); assert.equal(h.app.getPhase(), 'card'); assert.deepEqual(plain(h.app.getState()), snap);
  storage.getItem = getItem; restore();
  h.app.startRace(); assert.equal(h.app.getPhase(), 'racing'); assert.ok(saved(storage).activeRace);

  // 精算だけ書けなかったとき：警告し、保存できるまで次へ進めない
  const fix = quota(storage); h.app.skipRace(); const done = plain(h.app.getState());
  assert.equal(h.app.getPhase(), 'result'); assert.ok(banner(h).includes('結果の保存に失敗しました')); assert.ok(h.getEl('dlg-result').innerHTML.includes('結果の保存に失敗しました')); assert.ok(saved(storage).activeRace);
  h.app.nextRace(); assert.equal(h.app.getPhase(), 'result'); assert.equal(h.getEl('btn-next').disabled, false);
  fix(); h.app.nextRace(); assert.equal(h.app.getPhase(), 'card'); assert.equal(banner(h), '');
  assert.equal(saved(storage).activeRace, null); assert.equal(saved(storage).bankroll, done.bankroll); assert.deepEqual(saved(storage), plain(h.app.getState()));
});

test('M3 保存自体ができない環境: 警告は1回だけで、メモリ上で最後まで遊べる', () => {
  for (const getItem of [() => null, () => { throw new Error('SecurityError'); }]) {
    const storage = createStorage(); storage.getItem = getItem; quota(storage); const h = createHarness(storage);
    assert.ok(banner(h).includes('保存できません')); h.getEl('banner-close').click();
    assert.equal(h.app.buyHorse(0), true); playOut(h); h.app.nextRace();
    assert.equal(h.app.getPhase(), 'card'); assert.equal(h.app.getState().raceIndex, 1); assert.equal(h.app.getState().owned.record.runs, 1); assert.equal(banner(h), '');
  }
});

test('M4 壊れたセーブの組み合わせでも起動し、残高を守る', () => {
  const src = createHarness(createStorage(v2Save())); const raceSeed = seedForEvent(src, (e) => e.id === 'memo'); src.app.buyHorse(1); const owned = plain(src.app.getState().owned);
  const key = '1:0:' + raceSeed; const memo = { key, id: 'memo', resolved: true, choiceIdx: 0 }; const active = { raceIndex: 0, raceSeed, runSeed: 9, ride: -1, tickets: [], staked: 0 }; const evil = { toString: null };
  const load = (x) => createHarness(createStorage(v2Save(Object.assign({ v: 2, bankroll: 54300, raceSeed }, x))));

  let h = load({ activeRace: active, eventState: memo });
  assert.equal(h.app.getPhase(), 'card'); assert.equal(h.app.getState().activeRace, null); assert.equal(h.app.getState().bankroll, 54300); assert.equal(h.app.getState().eventState.resolved, true); assert.equal(h.app.getRace().v2, true);
  const rival = Object.assign({}, owned, { best: 2000, title: evil });
  h = load({ rivals: [rival], hallOfFame: [Object.assign({}, owned, { coat: evil })], owned: Object.assign({}, owned, { skill: evil }), eventState: { key, id: evil, resolved: true, choiceIdx: 0 }, activeRace: Object.assign({}, active, { gen: 2, tickets: [{ type: evil, picks: [0], stake: 100 }], staked: 100 }) });
  let st = plain(h.app.getState()); assert.equal(st.bankroll, 54300); assert.deepEqual([st.rivals, st.hallOfFame, st.owned, st.activeRace], [[], [], null, null]);
  assert.equal(plain(load({ rivals: [Object.assign({}, rival, { title: 'derby' })] }).app.getState()).rivals.length, 1, '正しいライバルは残す');

  // 名手の権利は、解決済みの依頼があるときだけ
  const offer = { key, id: 'offer', resolved: true, choiceIdx: 0 }; const pro = (x) => { const g = load(Object.assign({ owned, ownedEntered: true }, x)); return [g.app.getState().proJockeyBonus, g.app.getRace().horses[g.app.getRace().ownedIdx].pro, g.app.getState().bankroll]; };
  assert.deepEqual(pro({ proJockeyBonus: true, eventState: memo }), [false, false, 54300]); assert.deepEqual(pro({ proJockeyBonus: true }), [false, false, 54300]);
  assert.deepEqual(pro({ proJockeyBonus: true, eventState: Object.assign({}, offer, { resolved: false }) }), [false, false, 54300]); assert.deepEqual(pro({ eventState: offer }), [true, true, 54300]);

  // v1 で発走したレースの再開中に保存しても、次の起動で無効にならない。できごとボタンは出さない
  const storage = createStorage(v2Save({ raceSeed, activeRace: active, eventState: memo })); h = createHarness(storage);
  assert.equal(h.app.getPhase(), 'racing'); assert.equal(h.getEl('btn-event').hidden, true);
  h.getEl('btn-mute').click(); const again = createHarness(storage); assert.equal(again.app.getPhase(), 'racing'); assert.equal(again.app.getState().activeRace.gen, 1);
  again.app.skipRace(); assert.equal(saved(storage).v, 2); again.app.nextRace(); assert.equal(again.app.getRace().v2, true);
});

/** 本物の renderer.js のパドックを動かし、描かれた馬番の円の中心を記録する */
function createPaddockLab(w, h, dpr, scale) {
  let depth = 0; let frame = null; let badges = []; let onClick = null; const picked = [];
  const base = { save() { depth++; }, restore() { depth--; }, fillText(t, x, y) { if (!depth && /^[1-8]$/.test(t)) badges.push({ i: +t - 1, x, y: y - 0.5 }); } };
  const ctx2d = new Proxy(base, { get: (t, k) => (k in t ? t[k] : /Gradient$/.test(String(k)) ? () => ({ addColorStop() {} }) : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  const canvas = { clientWidth: w, clientHeight: h, width: 0, height: 0, getContext: () => ctx2d, getBoundingClientRect: () => ({ left: 13, top: 37, width: w * scale, height: h * scale }), addEventListener: (t, f) => { onClick = f; }, removeEventListener() {} };
  const win = { document: {}, devicePixelRatio: dpr, requestAnimationFrame: (f) => { frame = f; return 1; }, cancelAnimationFrame() {} }; win.window = win; vm.createContext(win);
  for (const src of [DATA_SRC, STABLE_SRC, ENGINE_SRC, RENDERER_SRC]) vm.runInContext(src, win);
  const paddock = win.KeibaRenderer.createPaddock(canvas, { onPick: (i) => picked.push(i) });
  return {
    win, paddock, picked, canvas, draw: (now) => { badges = []; frame(now); return badges; },
    click: (x, y) => { picked.length = 0; onClick({ clientX: 13 + x * scale, clientY: 37 + y * scale }); return picked.slice(); }
  };
}

test('M5 パドック: 描かれた馬番の中心を押すと、どの大きさでも必ずその馬が選ばれる', () => {
  for (const [w, h, dpr, scale] of [[296, 270, 3, 1], [396, 320, 2, 1], [860, 400, 1, 1], [396, 320, 2, 0.75], [860, 400, 1, 1.4]]) {
    const lab = createPaddockLab(w, h, dpr, scale); const race = lab.win.KeibaEngine.generateRace({ raceIndex: 4, seed: 3, v2: true, samples: 20 }); lab.paddock.start(race);
    let wrong = 0; let clicks = 0; let now = 1000;
    for (let f = 0; f < 1500; f++) {                        // 約75秒＝ほぼ1周ぶん
      const badges = lab.draw(now); now += 50; if (f % 5) continue;
      assert.equal(badges.length, 8);
      for (const b of badges) { clicks++; const got = lab.click(b.x, b.y); if (got.length !== 1 || got[0] !== b.i) wrong++; }
    }
    assert.equal(clicks, 2400); assert.equal(wrong, 0, [w, h, dpr, scale].join('x') + ' 誤選択 ' + wrong + '/' + clicks);
    assert.deepEqual(lab.click(-50, -50), []);
    const front = lab.draw(now).at(-1); assert.deepEqual(lab.click(front.x, front.y + 45), [front.i], '手前の馬体でも選べる');
    lab.canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 0, height: 0 }); assert.deepEqual(lab.click(10, 10), []);
  }
});

test('騎乗中断: 内部の着順が1着でも、愛馬の勝利・3着内には数えず、出走と疲れだけを残す', () => {
  const src = createHarness(createStorage(v2Save())); src.app.buyHorse(2);   // 無操作でも勝つことがある強い馬にしておく
  const owned = Object.assign(plain(src.app.getState().owned), { stats: { speed: 95, stamina: 95, burst: 95, guts: 95 }, apt: { turf: 'S', dirt: 'B', heavy: 'S' }, best: 1200, condition: 'best', gate: 3 });
  const storage = createStorage(v2Save({ v: 2, owned, ownedEntered: true })); const h = createHarness(storage); const own = h.app.getRace().ownedIdx; const before = plain(h.app.getState().owned);
  const runSeed = seedForRank(h, (r) => r === 1, true); h.E.randomSeed = () => runSeed;
  h.app.ui.mode = 'ride'; h.app.ui.rideIdx = own; h.app.startRace();
  const cut = createHarness(storage); const st = plain(cut.app.getState());
  assert.equal(cut.app.getRun().outcome.res.order[0], own, '内部では1着'); assert.equal(cut.app.getPhase(), 'result');
  assert.deepEqual(st.owned.record, { runs: 1, wins: 0, top3: 0, prize: 0 }); assert.equal(st.stats.ownedRuns, 1); assert.equal(st.stats.ownedWins, 0);
  assert.equal(st.owned.fatigue, before.fatigue + 30); assert.deepEqual(st.owned.form, before.form); assert.deepEqual(saved(storage), st);
});

test('注目馬・騎乗馬の選択は馬について回る: 休養・再出走・調教をしても別の馬に移らない', () => {
  const h = createHarness(createStorage(v2Save())); h.app.buyHorse(1); const own = h.app.getRace().ownedIdx; const { name } = h.app.getState().owned; const other = (own + 3) % 8; const otherName = h.app.getRace().horses[other].name;
  const tagged = () => [...h.getEl('entries').innerHTML.matchAll(/data-mark="(\d)"><span class="tag eye"/g)].map((m) => +m[1]);
  h.app.toggleMark(other); h.app.toggleMark(own); h.app.ui.rideIdx = other;
  assert.equal(h.app.trainHorse('wood'), true); assert.deepEqual(tagged(), [other, own].sort()); assert.equal(h.app.ui.watchIdx, own); assert.equal(h.app.ui.rideIdx, other);
  h.app.setEntered(false); assert.notEqual(h.app.getRace().horses[own].name, name); assert.deepEqual(tagged(), [other], '入れ替わった馬に印が移らない'); assert.equal(h.app.ui.rideIdx, other); assert.equal(h.app.getRace().horses[other].name, otherName);
  h.app.setEntered(true); assert.deepEqual(tagged(), [other, own].sort());
  h.app.startRace(); h.app.skipRace(); h.app.nextRace(); assert.deepEqual(plain(h.app.ui.marks), [], '次のレースでは白紙');
});

test('人気の情報: 確定時点の表示1番人気と一致し、以後は騎乗馬を切り替えても他馬の気配を覗けない', () => {
  const h = createHarness(createStorage(v2Save({ raceSeed: 12 }))); assert.equal(h.app.getState().eventState.id, 'fans');   // 騎乗補正で1番人気が入れ替わる出走表
  const race = h.app.getRace();
  const base = race.horses.find((x) => x.popularity === 1).idx;
  let shiftRide = -1; let shiftFav = -1;
  for (let i = 0; i < 8; i++) {
    const { win } = h.E.rideOdds(race, i);
    const fav = race.horses.reduce((a, b) => (win[b.idx] < win[a.idx] ? b : a)).idx;
    if (fav !== base) { shiftRide = i; shiftFav = fav; break; }
  }
  assert.ok(shiftRide >= 0, '騎乗補正で1番人気が変わる馬が存在する');
  h.app.ui.mode = 'ride'; h.app.ui.rideIdx = shiftRide; h.app.setType('win');
  assert.equal(h.app.chooseEvent(0), true);
  const frozen = h.app.getState().eventState.summary;
  assert.ok(frozen.includes(race.horses[shiftFav].number + '番' + race.horses[shiftFav].name), frozen);
  const btnHtml = h.getEl('btn-event').innerHTML;
  for (let i = -1; i < 8; i++) {
    h.app.ui.mode = i < 0 ? 'watch' : 'ride'; h.app.ui.rideIdx = Math.max(0, i); h.app.setType('win');
    assert.equal(h.getEl('btn-event').innerHTML, btnHtml, '確定後は騎乗馬を切り替えても情報が変化しない');
  }

  // summary が欠けた破損セーブでも通常人気で固定され、騎乗馬切替による覗き見はできない
  const hEmpty = createHarness(createStorage(v2Save({
    v: 2, raceSeed: 12,
    eventState: { key: '1:0:12', id: 'fans', resolved: true, choiceIdx: 0, summary: '' }
  })));
  const emptyHtml = hEmpty.getEl('btn-event').innerHTML;
  assert.ok(emptyHtml.includes(race.horses[base].number + '番' + race.horses[base].name), emptyHtml);
  for (let i = -1; i < 8; i++) {
    hEmpty.app.ui.mode = i < 0 ? 'watch' : 'ride'; hEmpty.app.ui.rideIdx = Math.max(0, i); hEmpty.app.setType('win');
    assert.equal(hEmpty.getEl('btn-event').innerHTML, emptyHtml);
  }
});

test('名手の依頼とパドックの案内: 休養中の注意、読み上げ用の手がかり、レース後の答え合わせ', () => {
  const src = createHarness(createStorage(v2Save())); src.app.buyHorse(1); const owned = plain(src.app.getState().owned);
  const raceSeed = seedForEvent(src, (e) => e.id === 'offer', { owned }); const h = createHarness(createStorage(v2Save({ v: 2, raceSeed, owned, ownedEntered: false })));
  const dlg = () => h.getEl('dlg-info').innerHTML; h.app.showEvent(); assert.ok(dlg().includes('※現在休養中。出走させると有効'));
  h.app.setEntered(true); h.app.showEvent(); assert.ok(!dlg().includes('休養中'));
  assert.equal(h.app.chooseEvent(0), true); assert.ok(h.getEl('btn-event').innerHTML.includes('愛馬をAI騎手に任せる場合のみ有効（自分で乗ると無効）'));

  h.app.openPaddock(); const labels = [...h.getEl('paddock-nums').innerHTML.matchAll(/aria-label="([^"]+)"/g)].map((m) => m[1]); const { horses } = h.app.getRace(); const at = (k) => horses.find((x) => x.paddock === k).idx;
  assert.equal(labels.length, 8); assert.ok(labels[at('hot')].includes('毛づや')); assert.ok(labels[at('tense')].includes('汗')); assert.equal(labels.filter((l) => l.includes('目立った様子はない')).length, 6);
  assert.ok(!h.getEl('paddock-nums').innerHTML.replace(/aria-label="[^"]+"/g, '').includes('毛づや'), '画面には答えを出さない'); h.app.closePaddock();
  const plainIdx = horses.find((x) => !x.paddock).idx; for (const i of [at('hot'), at('tense'), plainIdx]) h.app.toggleMark(i);
  assert.ok(!h.getEl('entries').innerHTML.includes('気配抜群')); playOut(h);
  const html = h.getEl('dlg-result').innerHTML; assert.equal(html.split('パドック答え合わせ').length, 2);
  for (const [i, t] of [[at('hot'), '気配抜群'], [at('tense'), 'イレ込み気味'], [plainIdx, '普段通り']]) assert.ok(html.includes(horses[i].name + '：' + t), t);
  h.app.nextRace(); playOut(h); assert.ok(!h.getEl('dlg-result').innerHTML.includes('パドック答え合わせ'), '注目馬がいなければ出さない');
});

test('配色: 能力評価の文字は新聞のどの地色でも 4.5:1 以上、フォーカスの二重線は明暗どちらでも 3:1 以上', () => {
  const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
  const lum = (c) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
  const v = (n) => css.match(new RegExp('--' + n + ': (#[0-9a-f]{6})'))[1]; const light = [v('paper'), v('paper-2'), '#fffaf0', '#fdeeb9', '#fffdf6', '#f4fbf4'];
  for (const g of 'SABCD') { const color = css.match(new RegExp('\\.g' + g + ' \\{ color: (#[0-9a-f]{6})'))[1]; for (const bg of light) assert.ok(ratio(color, bg) >= 4.5, g + ' ' + bg + ' ' + ratio(color, bg).toFixed(2)); }
  assert.match(css, /:focus-visible \{ outline: 3px solid var\(--gold\); outline-offset: 2px; box-shadow: 0 0 0 2px var\(--ink\) !important; \}/);
  for (const bg of light.concat(v('turf-950'), v('turf-900'), v('turf-800'), v('turf-700'), '#8f1418')) assert.ok(Math.max(ratio(v('gold'), bg), ratio(v('ink'), bg)) >= 3, bg);
});
