'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const DATA_SRC = fs.readFileSync(path.join(ROOT, 'js/data.js'), 'utf8');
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
  const audioStub = {
    unlock: noop, setMuted: (m) => !!m, isMuted: () => false, isAvailable: () => false,
    fanfare: noop, stopFanfare: noop, gate: noop, hoofbeats: noop, setCrowd: noop, setRain: noop,
    skill: noop, whip: noop, overheat: noop, shutter: noop, payout: noop, bigWin: noop, lose: noop,
    trophy: noop, click: noop, stamp: noop, error: noop, hush: noop
  };
  const rendererStub = {
    create: () => ({ reset: noop, draw: noop, resize: noop, destroy: noop }),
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
  vm.runInContext(ENGINE_SRC, ctx, { filename: 'engine.js' });
  vm.runInContext(APP_SRC, ctx, { filename: 'app.js' });

  function stepRaf(ms) {
    now += ms;
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, fn] of entries) fn(now);
  }

  return { ctx, app: ctx.KeibaApp, E: ctx.KeibaEngine, Data: ctx.KeibaData, doc, getEl, stepRaf, rafQueue };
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
