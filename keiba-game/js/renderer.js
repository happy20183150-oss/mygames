/* G1 ドリームダービー — Canvas 2D レース描画 */
(function (root) {
  'use strict';

  const Data = root.KeibaData;
  const Engine = root.KeibaEngine;
  const TAU = Math.PI * 2;
  const FONT = '"Hiragino Sans","Hiragino Kaku Gothic ProN","Yu Gothic UI","Yu Gothic","Meiryo","Noto Sans JP",sans-serif';
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  /** 座標から決まる擬似乱数（スクロールしても模様が揺れない） */
  const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

  const TURF = {
    '良': { a: '#5aa83f', b: '#4c9836', edge: '#3a7d2a', tuft: 'rgba(24,74,18,.34)', clod: ['#4f8a34', '#6b5a35'] },
    '稍重': { a: '#4d9739', b: '#418731', edge: '#326f27', tuft: 'rgba(18,62,16,.38)', clod: ['#44792e', '#5d4c2e'] },
    '重': { a: '#418033', b: '#38722d', edge: '#2b5b23', tuft: 'rgba(14,50,14,.42)', clod: ['#4c5a2c', '#4a3b25'] },
    '不良': { a: '#4b7036', b: '#42632f', edge: '#324d25', tuft: 'rgba(48,40,16,.45)', clod: ['#4d4022', '#3e301c'] }
  };
  const DIRT = {
    '良': { a: '#c49a68', b: '#ba8f5d', edge: '#9d764a', tuft: 'rgba(94,62,30,.28)', clod: ['#cda577', '#b08656'] },
    '稍重': { a: '#ac8253', b: '#a1784b', edge: '#85603a', tuft: 'rgba(74,46,20,.32)', clod: ['#a67e52', '#8c673f'] },
    '重': { a: '#8c6741', b: '#825f3b', edge: '#694b2e', tuft: 'rgba(52,32,14,.38)', clod: ['#7f5c39', '#5f452c'] },
    '不良': { a: '#73543a', b: '#6a4d35', edge: '#543c29', tuft: 'rgba(38,24,12,.42)', clod: ['#5f4530', '#4b3726'] }
  };
  const SKY = {
    day: { '晴': ['#3f9be0', '#a9dcf5', '#e6f6fb'], '曇': ['#8296a5', '#b7c4cc', '#dde3e5'], '雨': ['#4c5b68', '#7c8b96', '#a7b2b9'] },
    dusk: { '晴': ['#4a6fae', '#f0a978', '#ffe0ab'], '曇': ['#6d6f88', '#b99c97', '#e2cdbb'], '雨': ['#454a5c', '#73737f', '#9c969a'] },
    night: { '晴': ['#071230', '#152a5c', '#38508c'], '曇': ['#0d1427', '#232e4a', '#3d4a66'], '雨': ['#0a0f1c', '#1a2234', '#333d50'] }
  };

  /* ================================================================== *
   * 馬と騎手（単位長1 = 馬体の長さ。原点は馬体中央の接地点、右向き）
   * ================================================================== */
  function leg(ctx, hx, hy, a1, a2, l1, l2, w, color, hoof) {
    const kx = hx + Math.sin(a1) * l1; const ky = hy + Math.cos(a1) * l1;
    const fx = kx + Math.sin(a2) * l2; const fy = ky + Math.cos(a2) * l2;
    ctx.strokeStyle = color; ctx.lineCap = 'round';
    ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(kx, ky); ctx.stroke();
    ctx.lineWidth = w * 0.58; ctx.beginPath(); ctx.moveTo(kx, ky); ctx.lineTo(fx, fy); ctx.stroke();
    ctx.strokeStyle = hoof; ctx.lineWidth = w * 0.72;
    ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(fx + 0.026, fy + 0.006); ctx.stroke();
  }

  /**
   * o: { run(0:静止〜1:全力), whip, tilt, still(写真判定用に首と体の揺れを止める) }
   * パドック用: { walk(常歩の歩幅), nod(首の角度), ears(耳の前後), noRider, flip(左右反転中。ゼッケンの数字だけ戻す) }
   */
  function drawHorse(ctx, x, y, L, phase, horse, o) {
    const coat = horse.coat; const br = Data.BRACKETS[horse.bracket - 1];
    const run = o.run;                                      // 0:静止 1:全力
    const th = phase * TAU;
    const s = Math.sin; const c = Math.cos;
    const bob = o.still ? 0 : run * 0.022 * s(th * 1 + 0.6);
    const pitch = o.still ? 0 : run * 0.045 * s(th + 2.1);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(L, L);
    if (o.tilt) ctx.rotate(o.tilt);

    const front = (off) => { const p = th + off; return [run * (0.12 + 0.86 * s(p)), run * Math.max(0, c(p)) * 1.55]; };
    const hind = (off) => { const p = th + off; return [run * (-0.08 + 0.82 * s(p)), run * (0.12 + Math.max(0, c(p)) * 1.15)]; };
    const lift = -bob * 0.6;
    const drawLegs = (far) => {
      const col = far ? coat.shade : coat.leg;
      const stride = (off, lift1) => { const p = th + off; return [o.walk * s(p), Math.max(0, c(p)) * o.walk * lift1]; };   // 常歩は四肢が順番に出る
      const h = o.walk ? stride(far ? Math.PI : 0, 1.3) : hind(far ? 0.75 : 0);
      const f = o.walk ? stride(far ? Math.PI * 1.5 : Math.PI * 0.5, 1.7) : front(far ? Math.PI * 0.98 + 0.75 : Math.PI * 0.98);
      leg(ctx, -0.215 + (far ? 0.02 : 0), -0.40 + lift, h[0] + 0.02, h[0] - h[1] + 0.05, 0.2, 0.2, 0.072, col, '#17120f');
      leg(ctx, 0.165 + (far ? 0.02 : 0), -0.385 + lift, f[0], f[0] - f[1], 0.185, 0.2, 0.06, col, '#17120f');
    };
    drawLegs(true);

    ctx.translate(0, bob);
    ctx.rotate(pitch);

    // 尾
    const sw = run * 0.035 * s(th * 1 + 1.2);
    ctx.fillStyle = coat.mane;
    ctx.beginPath(); ctx.moveTo(-0.285, -0.53);
    ctx.bezierCurveTo(-0.38, -0.60 + sw, -0.47, -0.53 - sw, -0.50 - run * 0.05, -0.42 + sw + (1 - run) * 0.16);
    ctx.bezierCurveTo(-0.43, -0.43, -0.36, -0.44, -0.29, -0.46); ctx.closePath(); ctx.fill();

    // 首・頭（上下動）
    const nod = o.nod !== undefined ? o.nod : o.still ? 0 : run * 0.075 * s(th + 0.2) + (1 - run) * -0.16;
    ctx.save(); ctx.translate(0.15, -0.50); ctx.rotate(nod); ctx.translate(-0.15, 0.50);
    const g2 = ctx.createLinearGradient(0, -0.74, 0, -0.42); g2.addColorStop(0, coat.body); g2.addColorStop(1, coat.shade);
    ctx.fillStyle = coat.body;
    ctx.beginPath(); ctx.moveTo(0.07, -0.575);
    ctx.bezierCurveTo(0.17, -0.645, 0.25, -0.715, 0.335, -0.732);
    ctx.lineTo(0.348 + (o.ears || 0), -0.772); ctx.lineTo(0.368, -0.727);           // 耳
    ctx.bezierCurveTo(0.42, -0.70, 0.462, -0.655, 0.505, -0.607);
    ctx.bezierCurveTo(0.515, -0.582, 0.497, -0.562, 0.472, -0.566);
    ctx.bezierCurveTo(0.435, -0.578, 0.405, -0.59, 0.372, -0.60);
    ctx.bezierCurveTo(0.315, -0.565, 0.27, -0.49, 0.235, -0.405);
    ctx.lineTo(0.09, -0.42); ctx.closePath(); ctx.fill();
    ctx.fillStyle = g2; ctx.globalAlpha = 0.45; ctx.fill(); ctx.globalAlpha = 1;
    // たてがみ
    ctx.fillStyle = coat.mane;
    ctx.beginPath(); ctx.moveTo(0.352, -0.742);
    for (let i = 0; i <= 5; i++) {
      const t = i / 5; const mx = lerp(0.33, 0.08, t); const my = lerp(-0.738, -0.582, t) - Math.sin(t * Math.PI) * 0.012;
      ctx.lineTo(mx - 0.035 * run, my - 0.028 - 0.012 * s(th * 2 + i));
      ctx.lineTo(mx - 0.012, my + 0.022);
    }
    ctx.closePath(); ctx.fill();
    // 目・鼻・頭絡
    ctx.fillStyle = '#0c0a09'; ctx.beginPath(); ctx.arc(0.405, -0.672, 0.0105, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(0.492, -0.592, 0.006, 0, TAU); ctx.fill();
    ctx.strokeStyle = br.bg === '#ffffff' ? '#e9e9e9' : br.bg; ctx.lineWidth = 0.011;
    ctx.beginPath(); ctx.moveTo(0.365, -0.722); ctx.lineTo(0.382, -0.602); ctx.moveTo(0.45, -0.662); ctx.lineTo(0.432, -0.58); ctx.stroke();
    ctx.restore();

    // 胴体
    const g = ctx.createLinearGradient(0, -0.6, 0, -0.33);
    g.addColorStop(0, coat.body); g.addColorStop(0.55, coat.body); g.addColorStop(1, coat.shade);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(-0.30, -0.505);
    ctx.bezierCurveTo(-0.29, -0.60, -0.17, -0.61, -0.08, -0.572);
    ctx.bezierCurveTo(-0.01, -0.555, 0.04, -0.585, 0.10, -0.582);
    ctx.bezierCurveTo(0.19, -0.57, 0.252, -0.50, 0.246, -0.43);
    ctx.bezierCurveTo(0.235, -0.36, 0.16, -0.335, 0.08, -0.335);
    ctx.bezierCurveTo(-0.02, -0.335, -0.08, -0.37, -0.15, -0.375);
    ctx.bezierCurveTo(-0.22, -0.33, -0.29, -0.37, -0.305, -0.42); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.16)'; ctx.lineWidth = 0.014;
    ctx.beginPath(); ctx.moveTo(-0.27, -0.545); ctx.quadraticCurveTo(-0.17, -0.597, -0.09, -0.56); ctx.stroke();

    // ゼッケン（白地に馬番）
    ctx.fillStyle = '#fbfaf5';
    ctx.beginPath(); ctx.moveTo(-0.115, -0.565); ctx.lineTo(0.065, -0.565); ctx.lineTo(0.055, -0.41); ctx.lineTo(-0.105, -0.41); ctx.closePath(); ctx.fill();
    ctx.fillStyle = br.bg; ctx.fillRect(-0.106, -0.428, 0.162, 0.02);
    ctx.save(); if (o.flip) { ctx.translate(-0.05, 0); ctx.scale(-1, 1); } ctx.scale(0.01, 0.01);
    ctx.fillStyle = '#111'; ctx.font = '900 14px Arial,"Helvetica Neue",' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(horse.number), -2.5, -49.4); ctx.restore();

    // 騎手
    if (!o.noRider) drawRider(ctx, th, run, br, o);
    ctx.restore();

    ctx.save(); ctx.translate(x, y); ctx.scale(L, L);
    drawLegs(false);
    ctx.restore();
  }

  function drawRider(ctx, th, run, br, o) {
    const s = Math.sin;
    const push = run * 0.026 * s(th + 0.4);
    const silk = br.bg;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = '#f7f7f4'; ctx.lineWidth = 0.05;                 // 白ズボン
    ctx.beginPath(); ctx.moveTo(-0.045 + push, -0.688); ctx.lineTo(0.058, -0.635); ctx.stroke();
    ctx.strokeStyle = '#191919'; ctx.lineWidth = 0.034;                // ブーツ
    ctx.beginPath(); ctx.moveTo(0.058, -0.632); ctx.lineTo(0.082, -0.555); ctx.lineTo(0.112, -0.55); ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 0.098;
    ctx.beginPath(); ctx.moveTo(-0.038 + push, -0.718); ctx.lineTo(0.112 + push * 1.6, -0.775); ctx.stroke();
    ctx.strokeStyle = silk; ctx.lineWidth = 0.088;                     // 勝負服
    ctx.beginPath(); ctx.moveTo(-0.038 + push, -0.718); ctx.lineTo(0.112 + push * 1.6, -0.775); ctx.stroke();
    ctx.strokeStyle = br.fg; ctx.globalAlpha = 0.75; ctx.lineWidth = 0.018;
    ctx.beginPath(); ctx.moveTo(0.02 + push, -0.70); ctx.lineTo(0.045 + push, -0.79); ctx.stroke(); ctx.globalAlpha = 1;
    ctx.strokeStyle = silk; ctx.lineWidth = 0.034;                     // 腕
    ctx.beginPath(); ctx.moveTo(0.112 + push * 1.6, -0.765); ctx.lineTo(0.165 + push, -0.70); ctx.lineTo(0.235 + push * 1.6, -0.675); ctx.stroke();
    if (o.whip) {
      const wa = o.whip === 2 ? s(th * 2) * 0.5 : 0;
      ctx.strokeStyle = '#2a1a10'; ctx.lineWidth = 0.012;
      ctx.beginPath(); ctx.moveTo(0.06, -0.72); ctx.lineTo(-0.13, -0.80 + wa * 0.35); ctx.lineTo(-0.27, -0.72 + wa * 0.4); ctx.stroke();
    }
    ctx.fillStyle = '#e9b68f'; ctx.beginPath(); ctx.arc(0.182 + push * 1.6, -0.812, 0.032, 0, TAU); ctx.fill();
    ctx.fillStyle = silk; ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = 0.008;   // 帽子（枠色）
    ctx.beginPath(); ctx.arc(0.17 + push * 1.6, -0.832, 0.046, Math.PI * 0.98, TAU + 0.18); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(20,30,40,.85)'; ctx.fillRect(0.192 + push * 1.6, -0.826, 0.026, 0.015);
  }

  /** 伝説馬の紋章（深紅の盾に金の星） */
  function drawCrest(ctx, x, y, r) {
    ctx.beginPath(); ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y - r); ctx.lineTo(x + r, y + r * 0.2);
    ctx.quadraticCurveTo(x + r * 0.8, y + r, x, y + r * 1.4); ctx.quadraticCurveTo(x - r * 0.8, y + r, x - r, y + r * 0.2); ctx.closePath();
    ctx.fillStyle = '#a5121b'; ctx.fill(); ctx.strokeStyle = '#f2d368'; ctx.lineWidth = Math.max(1, r * 0.22); ctx.stroke();
    star(ctx, x, y + r * 0.1, r * 0.62, 5, 0.42, '#f2d368');
  }
  function star(ctx, x, y, r, points, inner, color) {
    ctx.fillStyle = color; ctx.beginPath();
    for (let i = 0; i < points * 2; i++) { const a = -Math.PI / 2 + i * Math.PI / points; const q = i % 2 ? r * inner : r; ctx.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); }
    ctx.closePath(); ctx.fill();
  }

  /* ================================================================== *
   * レンダラー本体
   * ================================================================== */
  function create(canvas) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    let W = 0; let H = 0; let dpr = 1;
    let race = null; let crowdTiles = []; let skyGrad = null;
    let particles = []; let time = 0; let wind = 0;         // wind: 1 追い風 / -1 向かい風 / 0 無風
    let snap = null;                                        // 写真判定用に切り取ったゴールの瞬間
    let cam = null; let chipX = []; let tagRow = []; let bend = 0; let ro = null; let dead = false;
    const reduced = !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);

    /** 表示サイズはCSS（親要素）だけが決める。canvas属性の変更がレイアウトへ戻らないので肥大化しない */
    function resize() {
      const box = canvas.parentElement || canvas;
      const w = clamp(Math.round(box.clientWidth), 0, 4096);
      const h = clamp(Math.round(box.clientHeight), 0, 2160);
      if (!w || !h) return;
      const d = clamp(root.devicePixelRatio || 1, 1, 2.5);
      if (w === W && h === H && d === dpr) return;
      W = w; H = h; dpr = d;
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      skyGrad = null;
    }
    if (root.ResizeObserver) { ro = new root.ResizeObserver(resize); ro.observe(canvas.parentElement || canvas); }
    root.addEventListener('resize', resize);

    function makeCrowd() {
      crowdTiles = [];
      const colors = ['#f2efe8', '#d8d2c6', '#c94f4f', '#3d6fb0', '#e6c35a', '#58a06a', '#2c2f38', '#e8a3b5', '#8b93a3', '#f7f7f7'];
      for (let k = 0; k < 3; k++) {
        const c = root.document.createElement('canvas'); c.width = 240; c.height = 60;
        const x = c.getContext('2d');
        x.fillStyle = race.info.sky === 'night' ? '#1c2233' : '#4b5261'; x.fillRect(0, 0, 240, 60);
        for (let r = 0; r < 6; r++) for (let i = 0; i < 40; i++) {
          const h = hash(k * 991 + r * 57 + i);
          if (h < 0.06) continue;
          const px = i * 6 + (r % 2) * 3; const py = 8 + r * 9.4;
          x.fillStyle = colors[Math.floor(h * 997) % colors.length]; x.fillRect(px, py, 4.8, 6);
          x.fillStyle = '#e2b793'; x.beginPath(); x.arc(px + 2.4, py - 1.6, 1.9, 0, TAU); x.fill();
        }
        crowdTiles.push(c);
      }
    }

    function reset(r) {
      race = r; wind = r.wind === '追い風' ? 1 : r.wind === '向かい風' ? -1 : 0; snap = null; particles = []; time = 0; bend = 0; skyGrad = null;
      cam = { x: 6, off: null, ref: '', refVal: 0, view: 0 };
      chipX = r.horses.map((_, i) => i); tagRow = r.horses.map(() => 0);
      resize(); makeCrowd();
    }

    /* ---------------- 座標系 ---------------- */
    let ppm = 20; let trackTop = 0; let trackBot = 0;
    const sx = (wx) => W / 2 + (wx - cam.x) * ppm;
    /** 奥のレーンほど右へずらし、斜め上から見た奥行きを出す（全オブジェクト共通なので前後関係は正確） */
    const SKEW = 0.0135; let skew = SKEW;
    const sxl = (wx, lane) => sx(wx) + lane * H * skew;
    const sxp = (wx, p) => W / 2 + (wx - cam.x) * ppm * p;
    const bendY = (px) => { const u = (px - W / 2) / (W / 2); return bend * u * u * H * 0.055; };
    const laneY = (lane, px) => lerp(trackBot - H * 0.035, trackTop + H * 0.035, clamp(lane / 8.4, -0.1, 1.1)) + bendY(px);
    const laneScale = (lane) => 1.12 - 0.03 * lane;

    function updateCamera(f) {
      const sim = f.sim; const D = race.distance;
      const pos = (r) => r.prevDist + (r.dist - r.prevDist) * sim.alpha;
      let lead = 0;
      for (const r of sim.runners) lead = Math.max(lead, pos(r));
      const remain = D - lead;
      const narrow = W < 600;
      const base = clamp(W / (narrow ? 20 : 25), 17, 44);
      const zoom = remain < 320 ? lerp(0.8, 1, clamp((remain - 60) / 260, 0, 1)) : 1;
      const startZoom = lead < 60 ? lerp(0.78, 1, clamp(lead / 60, 0, 1)) : 1;
      const wantView = base * Math.min(zoom, startZoom);
      cam.view = cam.view ? cam.view + (wantView - cam.view) * Math.min(1, f.dt * 1.6) : wantView;

      let idx = f.camMode === 'ride' && f.rideIdx >= 0 ? f.rideIdx : f.camMode === 'watch' ? f.watchIdx : -1;
      if (idx >= 0) {                                       // ゴール前は大きく離された馬より先頭争いを映す
        const back = lead - pos(sim.runners[idx]);
        if (remain < 110 && back > cam.view * 0.62) idx = -1;
      }
      const refVal = idx >= 0 ? pos(sim.runners[idx]) : lead;
      const key = String(idx);
      const target = idx >= 0 ? cam.view * 0.06 : -cam.view * 0.16;
      if (cam.off === null) cam.off = lead < 1 ? cam.view * 0.12 : target;
      else if (key !== cam.ref) cam.off += cam.refVal - refVal;
      cam.ref = key; cam.refVal = refVal;
      cam.off += (target - cam.off) * (1 - Math.exp(-f.dt * 2.2));
      let x = refVal + cam.off;
      const limit = D - cam.view * 0.10; const soft = cam.view * 0.3;   // ゴール前で滑らかに停止
      if (x > limit - soft) x = limit - soft * Math.exp(-(x - (limit - soft)) / soft);
      cam.x = x;
      ppm = W / cam.view;
      trackTop = H * (narrow ? 0.50 : 0.475); trackBot = H * 0.915;
      const seg = Engine.segmentAt(race, clamp(cam.x, 0, D));
      bend += ((seg.corner && cam.x < D ? 1 : 0) - bend) * (1 - Math.exp(-f.dt * 1.6));
    }

    /* ---------------- 背景 ---------------- */
    function drawSky() {
      const info = race.info; const cols = SKY[info.sky][race.weather];
      if (!skyGrad) { skyGrad = ctx.createLinearGradient(0, 0, 0, H * 0.5); cols.forEach((c, i) => skyGrad.addColorStop(i / 2, c)); }
      ctx.fillStyle = skyGrad; ctx.fillRect(0, 0, W, H * 0.6);
      const night = info.sky === 'night';
      if (night && race.weather !== '雨') {
        ctx.fillStyle = '#fff';
        for (let i = 0; i < 46; i++) { ctx.globalAlpha = 0.25 + 0.5 * Math.abs(Math.sin(time * 0.8 + i)); ctx.fillRect(hash(i) * W, hash(i + 99) * H * 0.3, 1.4, 1.4); }
        ctx.globalAlpha = 1;
      }
      if (race.weather === '晴') {
        const x = W * 0.78; const y = H * (info.sky === 'dusk' ? 0.27 : 0.16); const r = H * 0.42;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        const col = night ? '210,225,255' : info.sky === 'dusk' ? '255,214,140' : '255,250,215';
        g.addColorStop(0, 'rgba(' + col + ',.95)'); g.addColorStop(night ? 0.055 : 0.1, 'rgba(' + col + ',' + (night ? 0.8 : 0.75) + ')');
        g.addColorStop(night ? 0.07 : 0.16, 'rgba(' + col + ',.28)'); g.addColorStop(1, 'rgba(' + col + ',0)');
        ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }
      const n = race.weather === '晴' ? 4 : 8;
      const cc = night ? '70,84,120' : race.weather === '雨' ? '88,98,108' : race.weather === '曇' ? '236,240,242' : '255,255,255';
      for (let i = 0; i < n; i++) {
        const span = W * 1.5; const w = H * (0.22 + hash(i + 5) * 0.25);
        let x = (hash(i) * span + time * 5 - cam.x * 0.35) % span; if (x < 0) x += span; x -= W * 0.25;
        const y = H * (0.05 + hash(i + 40) * 0.2);
        ctx.fillStyle = 'rgba(' + cc + ',' + (race.weather === '晴' ? 0.6 : 0.5) + ')';
        ctx.beginPath(); ctx.ellipse(x, y, w * 0.5, w * 0.1, 0, 0, TAU); ctx.ellipse(x - w * 0.15, y - w * 0.07, w * 0.2, w * 0.1, 0, 0, TAU);
        ctx.ellipse(x + w * 0.12, y - w * 0.09, w * 0.25, w * 0.13, 0, 0, TAU); ctx.fill();
      }
    }

    function drawFar() {
      const night = race.info.sky === 'night'; const wet = race.weather === '雨';
      const base = trackTop + 6;
      ctx.fillStyle = night ? '#0f1a36' : race.info.sky === 'dusk' ? '#7d6a84' : wet ? '#66757c' : '#86a9b0';
      ctx.beginPath(); ctx.moveTo(0, base);
      for (let x = 0; x <= W + 12; x += 12) {
        const w = x + cam.x * ppm * 0.05;
        ctx.lineTo(x, base - H * (0.13 + 0.035 * Math.sin(w * 0.006) + 0.02 * Math.sin(w * 0.017 + 2)));
      }
      ctx.lineTo(W, base); ctx.fill();
      // 街並み
      const p = 0.16; const step = 5; const i0 = Math.floor((cam.x - cam.view / p / 2) / step) - 1; const i1 = i0 + Math.ceil(cam.view / p / step) + 3;
      for (let i = i0; i < i1; i++) {
        const h = hash(i * 3.3); if (h < 0.3) continue;
        const x = sxp(i * step, p); const bw = step * ppm * p * (0.6 + h * 0.5); const bh = H * (0.035 + h * 0.085);
        ctx.fillStyle = night ? '#1a2747' : wet ? '#74838a' : race.info.sky === 'dusk' ? '#8d7a8c' : '#9db8bd';
        ctx.fillRect(x, base - bh, bw, bh);
        if (night) { ctx.fillStyle = 'rgba(255,214,130,.75)'; for (let k = 0; k < 5; k++) if (hash(i * 7 + k) > 0.45) ctx.fillRect(x + 2 + (k % 3) * bw * 0.28, base - bh + 4 + k * bh * 0.16, 2, 2); }
      }
    }

    function drawTrees() {
      const p = 0.55; const step = 5.5; const base = trackTop + 3;
      const night = race.info.sky === 'night'; const autumn = race.id === 'tennosho'; const spring = race.id === 'satsuki' || race.id === 'takamatsu'; const winter = race.id === 'arima';
      const i0 = Math.floor((cam.x - cam.view / p / 2) / step) - 1; const i1 = i0 + Math.ceil(cam.view / p / step) + 3;
      for (let i = i0; i < i1; i++) {
        const wx = i * step; const seg = Engine.segmentAt(race, clamp(wx, 0, race.distance));
        if (seg.type === 'home' || wx > race.distance - 30) continue;
        const h = hash(i * 1.7); const x = sxp(wx + h * 2, p); const r = H * (0.045 + h * 0.035); const y = base + bendY(x);
        ctx.fillStyle = night ? '#1b1a1c' : '#5b4630'; ctx.fillRect(x - 2, y - r * 1.1, 4, r * 1.1);
        let col = h > 0.5 ? '#3d7a3a' : '#2f6a35';
        if (autumn) col = h > 0.6 ? '#c9682b' : h > 0.3 ? '#d8a02f' : '#a83e2a';
        if (spring && h > 0.35) col = h > 0.65 ? '#f3b9cb' : '#eaa3bb';
        if (winter) col = h > 0.5 ? '#6d6a45' : '#3f5f3a';
        if (night) col = h > 0.5 ? '#16302a' : '#122822';
        ctx.fillStyle = col;
        ctx.save(); if (wind) ctx.transform(1, 0, -wind * (0.16 + 0.07 * Math.sin(time * 4 + i)), 1, wind * (0.16 + 0.07 * Math.sin(time * 4 + i)) * y, 0);
        ctx.beginPath(); for (const [dx, dy, q] of [[0, 1.6, 1], [-0.7, 1.15, 0.72], [0.7, 1.15, 0.72]]) { ctx.moveTo(x + (dx + q) * r, y - r * dy); ctx.arc(x + dx * r, y - r * dy, r * q, 0, TAU); } ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.12)'; ctx.beginPath(); ctx.arc(x + r * 0.25, y - r * 1.85, r * 0.5, 0, TAU); ctx.fill();
        ctx.restore();
      }
    }

    function drawStand(excite) {
      const p = 0.55; const base = trackTop + 2; const night = race.info.sky === 'night';
      for (const seg of race.segments) {
        if (seg.type !== 'home') continue;
        const to = seg.to >= race.distance ? seg.to + 70 : seg.to - 4;
        const x0 = sxp(Math.max(seg.from + 14, seg.to - 420), p); const x1 = sxp(to, p);
        if (x1 < -20 || x0 > W + 20 || x1 - x0 < 10) continue;
        const a = Math.max(-10, x0); const b = Math.min(W + 10, x1);
        const top = base - H * 0.305;
        ctx.fillStyle = night ? '#2a3350' : '#cfd6da'; ctx.fillRect(a, top + H * 0.045, b - a, base - top - H * 0.045);
        // 屋根
        ctx.fillStyle = night ? '#39466b' : '#f3f5f4'; ctx.beginPath(); ctx.moveTo(a, top + H * 0.05); ctx.lineTo(a, top + H * 0.012); ctx.lineTo(b, top + H * 0.012); ctx.lineTo(b, top + H * 0.05); ctx.fill();
        ctx.fillStyle = '#c9a227'; ctx.fillRect(a, top + H * 0.046, b - a, 3);
        // ガラス窓の貴賓席
        ctx.fillStyle = night ? '#ffdf9a' : '#5d7f93'; ctx.fillRect(a, top + H * 0.115, b - a, H * 0.026);
        // 観客席（タイルごとに跳ねる）
        const tw = H * 0.32; const th = H * 0.08;
        const rows = [top + H * 0.052, top + H * 0.145, top + H * 0.215];
        const k0 = Math.floor((a - x0) / tw); const k1 = Math.ceil((b - x0) / tw);
        ctx.save(); ctx.beginPath(); ctx.rect(a, top + H * 0.052, b - a, H * 0.063); ctx.rect(a, top + H * 0.143, b - a, base - top - H * 0.143); ctx.clip();
        for (let r = 0; r < 3; r++) for (let k = k0; k < k1; k++) {
          const amp = (reduced ? 0.4 : 1) * H * 0.0035 * (0.4 + excite * 2.4);
          const hop = Math.abs(Math.sin(time * (3 + excite * 5) + k * 1.9 + r * 1.3)) * amp;
          ctx.drawImage(crowdTiles[((k + r) % 3 + 3) % 3], x0 + k * tw, rows[r] - hop, tw + 1, th);
        }
        // カメラのフラッシュ
        if (excite > 0.45) for (let i = 0; i < 7; i++) if (Math.random() < excite * 0.22) {
          const fx = lerp(a, b, Math.random()); const fy = top + H * (0.06 + Math.random() * 0.2);
          ctx.fillStyle = 'rgba(255,255,255,.95)'; ctx.beginPath(); ctx.arc(fx, fy, 1.6 + Math.random() * 2.4, 0, TAU); ctx.fill();
        }
        ctx.restore();
        // 柱と応援幕
        const pil = 24 * ppm * p;
        for (let k = 0; k * pil + x0 < b; k++) {
          const px = x0 + k * pil; if (px < a - pil) continue;
          ctx.fillStyle = night ? 'rgba(70,84,125,.9)' : 'rgba(240,243,243,.92)'; ctx.fillRect(px, top + H * 0.045, 4, base - top - H * 0.045);
          if (wind) drawFlag(px + 2, top + H * 0.012, H * 0.055, Data.BRACKETS[(k * 5 + 2) % 8].bg, k);
          if (k % 2 === 0) {
            const bw = pil * 0.62; const bx = px + pil * 0.2; const by = base - H * 0.033;
            ctx.fillStyle = Data.BRACKETS[(k * 3) % 8].bg; ctx.fillRect(bx, by, bw, H * 0.028);
            ctx.fillStyle = Data.BRACKETS[(k * 3) % 8].fg; ctx.font = '700 ' + Math.round(H * 0.019) + 'px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText('がんばれ ' + race.horses[(k * 3) % 8].name, bx + bw / 2, by + H * 0.0145, bw - 6);
          }
        }
      }
      // ターフビジョン
      const vx = sxp(race.distance + 4, p); const vw = H * 0.36; const vh = H * 0.15;
      if (vx > -vw && vx < W + vw) {
        const vy = base - H * 0.375;
        ctx.fillStyle = '#20242c'; ctx.fillRect(vx - vw / 2 - 5, vy - 5, vw + 10, vh + 10);
        ctx.fillStyle = '#0a1410'; ctx.fillRect(vx - vw / 2, vy, vw, vh);
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = '#ffcf4d'; ctx.font = '800 ' + Math.round(H * 0.046) + 'px ' + FONT; ctx.fillText(race.name, vx, vy + vh * 0.38, vw - 14);
        ctx.fillStyle = '#d7efe0'; ctx.font = '600 ' + Math.round(H * 0.026) + 'px ' + FONT; ctx.fillText(race.surface + race.distance + 'm  ' + race.weather + '・' + race.track, vx, vy + vh * 0.76, vw - 14);
      }
    }

    /** 屋根の旗。風下へなびく */
    function drawFlag(x, y, h, color, k) {
      ctx.strokeStyle = '#d9dedf'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - h); ctx.stroke();
      const wave = (u) => Math.sin(time * 11 + k * 1.7 - u * 5) * h * 0.09 * u; const n = 6; const len = h * 1.05 * wind; const d = h * 0.46;
      ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(x, y - h);
      for (let i = 1; i <= n; i++) ctx.lineTo(x + len * i / n, y - h + wave(i / n));
      for (let i = n; i >= 0; i--) ctx.lineTo(x + len * i / n, y - h + d + wave(i / n));
      ctx.closePath(); ctx.fill();
    }

    /** 風の筋。右向きに走る馬に対して、追い風は右へ、向かい風は左へ流れる */
    function drawWind() {
      if (!wind) return;
      const n = reduced ? 8 : Math.round(clamp(W / 42, 10, 26)); ctx.lineCap = 'round'; ctx.strokeStyle = '#ffffff';
      for (let i = 0; i < n; i++) {
        const u = (hash(i * 5.3) + time * (reduced ? 0.12 : 0.5 + hash(i) * 0.45)) % 1; const len = W * (0.06 + hash(i + 3) * 0.09);
        const x = wind > 0 ? lerp(-len, W + len, u) : lerp(W + len, -len, u); const y = H * (0.22 + hash(i + 21) * 0.66) + Math.sin(u * 7 + i) * H * 0.012;
        ctx.globalAlpha = 0.34 * Math.sin(u * Math.PI); ctx.lineWidth = 1 + hash(i + 8) * 1.6;
        ctx.beginPath(); ctx.moveTo(x - wind * len, y); ctx.quadraticCurveTo(x - wind * len * 0.4, y - H * 0.012, x, y); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    /* ---------------- 馬場 ---------------- */
    function curvePath(yOf) {
      const n = 16;
      for (let i = 0; i <= n; i++) { const px = (W * i) / n; const y = yOf(px); if (i) ctx.lineTo(px, y); else ctx.moveTo(px, y); }
    }
    function drawRail(yOf, h, w, postGap, dark) {
      const i0 = Math.floor((cam.x - cam.view / 2) / postGap) - 1; const i1 = i0 + Math.ceil(cam.view / postGap) + 3;
      ctx.strokeStyle = dark ? '#c9d2d6' : '#e9eef0'; ctx.lineWidth = w * 0.75; ctx.lineCap = 'butt';
      ctx.beginPath(); for (let i = i0; i < i1; i++) { const x = sx(i * postGap); const y = yOf(x); ctx.moveTo(x, y); ctx.lineTo(x, y - h); } ctx.stroke();
      ctx.strokeStyle = 'rgba(0,0,0,.22)'; ctx.lineWidth = w; ctx.beginPath(); curvePath((x) => yOf(x) - h + w * 0.7); ctx.stroke();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = w; ctx.beginPath(); curvePath((x) => yOf(x) - h); ctx.stroke();
    }

    function drawTrack() {
      const turf = race.surface === '芝'; const pal = (turf ? TURF : DIRT)[race.track]; const wet = Data.TRACKS[race.track].wet;
      const topOf = (x) => trackTop + bendY(x); const botOf = (x) => trackBot + bendY(x);
      ctx.fillStyle = turf ? pal.edge : '#3f7a35'; ctx.fillRect(0, trackTop, W, H - trackTop);
      ctx.save();
      ctx.beginPath(); curvePath(topOf);
      for (let i = 16; i >= 0; i--) { const px = (W * i) / 16; ctx.lineTo(px, botOf(px)); }
      ctx.closePath(); ctx.fillStyle = pal.a; ctx.fill(); ctx.clip();
      const band = 10; const b0 = Math.floor((cam.x - cam.view / 2) / band) - 1; const b1 = b0 + Math.ceil(cam.view / band) + 3;
      const sk = 8.9 * H * skew; ctx.fillStyle = pal.b;
      for (let i = b0; i < b1; i++) if (((i % 2) + 2) % 2 === 0) {
        const x = sx(i * band); ctx.beginPath(); ctx.moveTo(x + sk, trackTop - 5); ctx.lineTo(x + sk + band * ppm, trackTop - 5); ctx.lineTo(x - 5 + band * ppm, trackBot + H * 0.06); ctx.lineTo(x - 5, trackBot + H * 0.06); ctx.fill();
      }
      // 芝目・砂目
      const cell = 1.6; const c0 = Math.floor((cam.x - cam.view / 2) / cell) - 1; const c1 = c0 + Math.ceil(cam.view / cell) + 3;
      ctx.strokeStyle = pal.tuft; ctx.lineWidth = 1.3; ctx.beginPath();
      for (let i = c0; i < c1; i++) for (let k = 0; k < 7; k++) {
        const h = hash(i * 13.7 + k * 5.1); const x = sx((i + h) * cell); const y = lerp(trackTop + 4, trackBot - 2, (k + hash(i + k * 31)) / 7) + bendY(x);
        if (turf) { ctx.moveTo(x, y); ctx.lineTo(x - 2, y - 4 - h * 3); ctx.moveTo(x + 2, y); ctx.lineTo(x + 4, y - 3 - h * 2); }
        else { ctx.moveTo(x, y); ctx.lineTo(x + 8 + h * 14, y); }
      }
      ctx.stroke();
      if (wet >= 0.6) {
        const night = race.info.sky === 'night';
        for (let i = Math.floor(c0 / 5); i < c1 / 5 + 1; i++) {
          const h = hash(i * 9.1); if (h > wet * 0.85) continue;
          const x = sx(i * 8 + h * 5); const y = lerp(trackTop + 12, trackBot - 10, hash(i * 4.7)) + bendY(x);
          ctx.fillStyle = night ? 'rgba(150,175,225,.24)' : 'rgba(196,214,224,.32)'; ctx.beginPath(); ctx.ellipse(x, y, ppm * (0.7 + h), H * 0.009, 0, 0, TAU); ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,.2)'; ctx.beginPath(); ctx.ellipse(x - 4, y - 1, ppm * 0.4, H * 0.003, 0, 0, TAU); ctx.fill();
        }
      }
      const sh = ctx.createLinearGradient(0, trackTop, 0, trackBot);
      sh.addColorStop(0, 'rgba(10,30,20,.28)'); sh.addColorStop(0.18, 'rgba(10,30,20,0)'); sh.addColorStop(1, race.info.sky === 'night' ? 'rgba(4,8,28,.20)' : 'rgba(255,255,230,.07)');
      ctx.fillStyle = sh; ctx.fillRect(0, trackTop - 4, W, trackBot - trackTop + H * 0.08);
      // ゴール線
      const gx = sx(race.distance);
      if (gx > -40 && gx < W + 40) {
        const line = (off, w, col) => {                      // 各レーンのゴール位置を結ぶ（馬の鼻先と正確に一致）
          ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath();
          for (let l = -1.2; l <= 9.6; l += 0.9) { const x = sxl(race.distance, l) + off; const y = lerp(trackBot - H * 0.035, trackTop + H * 0.035, l / 8.4) + bendY(x); if (l < -1) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
          ctx.stroke();
        };
        line(3, 6, 'rgba(255,255,255,.94)'); line(7, 2, 'rgba(215,38,43,.9)');
      }
      ctx.restore();
    }

    function drawPoles() {
      for (let m = 200; m < race.distance; m += 200) {
        if (m > 1000) break;
        const x = sxl(race.distance - m, 8.9); if (x < -60 || x > W + 60) continue;
        const y = trackTop + bendY(x); const h = H * 0.125; const key = m === 1000 || m === 600 || m === 400 || m === 200;
        for (let i = 0; i < 5; i++) { ctx.fillStyle = i % 2 ? '#ffffff' : '#d7262b'; ctx.fillRect(x - 3, y - h + (h * i) / 5, 6, h / 5 + 0.5); }
        if (!key) continue;
        const w = H * 0.085; ctx.fillStyle = '#103d26'; ctx.strokeStyle = '#e7c75a'; ctx.lineWidth = 2;
        rounded(x - w / 2, y - h - H * 0.036, w, H * 0.044, 4); ctx.fill(); ctx.stroke();
        text(String(m), x, y - h - H * 0.013, Math.round(H * 0.031), '#fff', '800');
      }
    }

    function drawGoal(front) {
      const x = sxl(race.distance, front ? -0.9 : 8.9) + 3; if (x < -80 || x > W + 80) return;
      if (!front) {
        const y = trackTop + bendY(x); const h = H * 0.22;
        for (let i = 0; i < 8; i++) { ctx.fillStyle = i % 2 ? '#fff' : '#d7262b'; ctx.fillRect(x - 5, y - h + (h * i) / 8, 10, h / 8 + 0.5); }
        ctx.beginPath(); ctx.arc(x, y - h - H * 0.035, H * 0.052, 0, TAU); ctx.fillStyle = '#d7262b'; ctx.fill();
        ctx.lineWidth = 4; ctx.strokeStyle = '#f2d368'; ctx.stroke();
        text('ゴール', x, y - h - H * 0.034, Math.round(H * 0.028), '#fff', '900');
      } else {
        const y = trackBot + bendY(x) + H * 0.02; const h = H * 0.12;
        for (let i = 0; i < 5; i++) { ctx.fillStyle = i % 2 ? '#fff' : '#d7262b'; ctx.fillRect(x - 6, y - h + (h * i) / 5, 12, h / 5 + 0.5); }
        ctx.beginPath(); ctx.arc(x, y - h, 9, 0, TAU); ctx.fillStyle = '#f2d368'; ctx.fill();
      }
    }

    function gateStall(lane, open) {
      const x = sxl(0.35, lane); if (x < -160 || x > W + 80) return;
      const s = laneScale(lane); const y = laneY(lane, x) + H * 0.012; const h = ppm * 2.6 * s; const back = ppm * 3.3 * s;
      ctx.fillStyle = '#e8ecec'; ctx.fillRect(x - back, y - h, 5, h); ctx.fillRect(x - 3, y - h, 6, h);
      ctx.fillStyle = '#1c6b3f'; ctx.fillRect(x - back - 3, y - h - 8, back + 9, 10);
      ctx.fillStyle = '#d9b84a'; ctx.fillRect(x - back - 3, y - h + 1, back + 9, 2);
      ctx.fillStyle = 'rgba(28,107,63,.55)'; ctx.fillRect(x - back, y - h * 0.42, back, h * 0.07);
      if (open < 1) { ctx.globalAlpha = 1 - open; ctx.fillStyle = '#2b8a55'; ctx.fillRect(x - 2, y - h * 0.85, 5 + open * 18, h * 0.68); ctx.globalAlpha = 1; }
    }

    /* ---------------- パーティクル ---------------- */
    function spawn(p) { if (particles.length < 320) particles.push(p); }
    function updateParticles(dt) {
      let n = 0;
      for (const p of particles) {
        p.life -= dt; if (p.life <= 0) continue;
        p.x += p.vx * dt; p.z += p.vz * dt; p.vz -= p.g * dt; if (p.z < 0) { p.z = 0; p.vz *= -0.2; }
        particles[n++] = p;
      }
      particles.length = n;
    }
    function drawParticles() {
      for (const p of particles) {
        const x = sxl(p.x, p.lane); if (x < -20 || x > W + 20) continue;
        const y = laneY(p.lane, x) - p.z * ppm; const a = clamp(p.life / p.max, 0, 1);
        ctx.globalAlpha = a * p.alpha; ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(x, y, p.size * ppm * (p.grow ? 1 + (1 - a) * p.grow : 1), 0, TAU); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    /* ---------------- 文字・パネル ---------------- */
    function rounded(x, y, w, h, r) {
      const q = Math.min(r, w / 2, h / 2);
      ctx.beginPath(); ctx.moveTo(x + q, y); ctx.arcTo(x + w, y, x + w, y + h, q); ctx.arcTo(x + w, y + h, x, y + h, q);
      ctx.arcTo(x, y + h, x, y, q); ctx.arcTo(x, y, x + w, y, q); ctx.closePath();
    }
    function text(str, x, y, size, color, weight, align, maxW) {
      ctx.font = (weight || '700') + ' ' + size + 'px ' + FONT; ctx.textAlign = align || 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = color;
      if (maxW) ctx.fillText(str, x, y, maxW); else ctx.fillText(str, x, y);
    }

    /* ---------------- 馬群 ---------------- */
    function drawField(f) {
      const sim = f.sim; const items = [];
      for (const r of sim.runners) {
        const fix = f.at && f.at.runners[r.idx];              // 写真判定用：1着馬のゴール時刻に固定した位置
        const d = fix ? fix.dist : r.prevDist + (r.dist - r.prevDist) * sim.alpha; const lane = fix ? fix.lane : r.prevLane + (r.lane - r.prevLane) * sim.alpha;
        const x = sxl(d, lane); const s = laneScale(lane); const y = laneY(lane, x); const L = ppm * Engine.HORSE_LEN * 1.16 * s;
        items.push({ r, d, lane, x, y, L, s, i: r.idx });
      }
      items.sort((a, b) => b.lane - a.lane);
      const night = race.info.sky === 'night'; const turf = race.surface === '芝'; const wet = Data.TRACKS[race.track].wet;
      const pal = (turf ? TURF : DIRT)[race.track];
      const nearGate = cam.x - cam.view / 2 < 4;
      for (const it of items) {
        const r = it.r; const h = r.horse; const cx = it.x - it.L * (f.at ? 0.508 : 0.5);
        const focus = it.i === f.rideIdx || (f.camMode === 'watch' && it.i === f.watchIdx) || (f.rideIdx < 0 && it.i === f.watchIdx);
        if (nearGate) gateStall(it.i * 1.05, f.gateOpen);
        if (it.x < -it.L * 0.6 || cx > W + it.L) continue;
        ctx.fillStyle = night ? 'rgba(0,0,10,.36)' : race.weather === '晴' ? 'rgba(10,25,8,.34)' : 'rgba(10,25,8,.2)';
        ctx.beginPath(); ctx.ellipse(cx - it.L * 0.02, it.y + 1, it.L * 0.42, it.L * 0.055, 0, 0, TAU); ctx.fill();
        if (focus) {
          const own = it.i === f.rideIdx; ctx.strokeStyle = own ? '#ffd84a' : '#ffffff'; ctx.lineWidth = 2.5;
          ctx.globalAlpha = 0.65 + 0.3 * Math.sin(time * 5); ctx.beginPath(); ctx.ellipse(cx, it.y + 1, it.L * 0.5, it.L * 0.085, 0, 0, TAU); ctx.stroke(); ctx.globalAlpha = 1;
        }
        if (h.legend) {                                       // 伝説馬は足元に深紅の輪
          ctx.strokeStyle = '#c21c28'; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(cx, it.y + 1, it.L * 0.46, it.L * 0.07, 0, 0, TAU); ctx.stroke();
        }
        const skill = sim.t < r.skillUntil && r.skillFired; const whip = sim.t < r.whipUntil;
        if (skill && !r.finished) {
          const g = ctx.createRadialGradient(cx, it.y - it.L * 0.4, it.L * 0.08, cx, it.y - it.L * 0.4, it.L * 0.78);
          const pulse = 0.55 + 0.2 * Math.sin(time * 14);
          g.addColorStop(0, 'rgba(255,240,150,' + pulse + ')'); g.addColorStop(0.5, 'rgba(255,170,40,' + pulse * 0.5 + ')'); g.addColorStop(1, 'rgba(255,120,20,0)');
          ctx.fillStyle = g; ctx.fillRect(cx - it.L, it.y - it.L * 1.25, it.L * 2, it.L * 1.6);
        }
        if ((skill || whip) && !r.finished) {
          ctx.strokeStyle = skill ? 'rgba(255,238,160,.85)' : 'rgba(255,255,255,.6)'; ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.beginPath();
          for (let k = 0; k < 5; k++) { const o = (time * 3.2 + k * 0.37 + it.i) % 1; const yy = it.y - it.L * (0.16 + k * 0.14); ctx.moveTo(cx - it.L * (0.55 + o * 0.45), yy); ctx.lineTo(cx - it.L * (0.8 + o * 0.6), yy); }
          ctx.stroke();
        }
        const run = clamp(r.v / 13, 0, 1);
        const idle = run < 0.05 ? Math.sin(time * 2 + it.i * 1.7) * 0.02 : 0;
        const final = race.distance - r.dist < 400 && !r.finished;
        drawHorse(ctx, cx, it.y + idle * 4, it.L, it.d / 8.2 + it.i * 0.31, h, { run, whip: final ? (it.i === f.rideIdx ? (whip ? 2 : 1) : 2) : 0, tilt: f.at ? 0 : bend * -0.012, still: !!f.at });
        if (h.legend) drawCrest(ctx, cx - it.L * 0.19, it.y - it.L * 0.5, it.L * 0.05);

        // 土煙・芝・水しぶき・汗
        if (r.v > 6 && f.dt > 0) {
          const rate = f.dt * f.timeScale * (wet >= 0.6 ? 20 : 15);
          if (Math.random() < rate) {
            const splash = wet >= 0.6 && Math.random() < 0.6;
            spawn({ x: it.d - Engine.HORSE_LEN * (0.6 + Math.random() * 0.5), lane: it.lane - 0.05, z: 0.05, vx: r.v * 0.45 + Math.random() * 3, vz: 1.6 + Math.random() * 2.6, g: 9, life: 0.55, max: 0.55, size: 0.045 + Math.random() * 0.05, alpha: 0.9, color: splash ? '#cfe0e8' : pal.clod[Math.random() < 0.5 ? 0 : 1] });
          }
          if (!turf && wet < 0.6 && Math.random() < rate * 0.7) spawn({ x: it.d - Engine.HORSE_LEN, lane: it.lane, z: 0.12, vx: r.v * 0.35, vz: 0.5, g: 0, life: 0.8, max: 0.8, size: 0.2, grow: 1.8, alpha: 0.2, color: '#e2c49a' });
          if (r.energy < 0.05 && !r.finished && Math.random() < f.dt * 7) spawn({ x: it.d - Engine.HORSE_LEN * 0.25, lane: it.lane - 0.02, z: 1.7 * it.s, vx: r.v * 0.8, vz: 1.4, g: 7, life: 0.6, max: 0.6, size: 0.055, alpha: 0.95, color: '#bfe6ff' });
        }
      }
      return items;
    }

    /** 馬名札。重要な馬から順に、空いている段へ重ならないよう配置する */
    function drawTags(items, f) {
      const gate = f.gateOpen <= 0;
      const narrow = W < 600; const fs = narrow ? 10 : 12; const hTag = fs + 7; const placed = [];
      const isFocus = (i) => i === f.rideIdx || i === f.watchIdx;
      const pri = items.slice().sort((a, b) => (isFocus(b.i) - isFocus(a.i)) || a.r.rank - b.r.rank);
      const floor = narrow ? 118 : 62;
      for (const it of pri) {
        if (it.x < -10 || it.x - it.L > W + 10) continue;
        if (gate && !isFocus(it.i)) continue;
        const own = it.i === f.rideIdx; const foc = isFocus(it.i); const br = Data.BRACKETS[it.r.horse.bracket - 1];
        const size = foc ? fs + 2 : fs; const th = foc ? hTag + 4 : hTag;
        ctx.font = (foc ? '800 ' : '700 ') + size + 'px ' + FONT;
        const hs = it.r.horse; const full = (hs.owned ? '★' : '') + hs.name; const wFull = ctx.measureText(full).width + th + 9;
        const cx = it.x - it.L * 0.3; const base = it.y - it.L * 0.97 - th;
        const tryPlace = (w, rows) => {
          const x = clamp(cx - w / 2, 3, W - w - 3);
          const seq = [tagRow[it.i]]; for (let k = 0; k < rows; k++) if (k !== tagRow[it.i]) seq.push(k);
          for (const k of seq) {
            if (k >= rows) continue;
            const y = base - k * (hTag * 0.62);
            if (y < floor) continue;
            if (placed.every((q) => x > q.x + q.w + 2 || x + w < q.x - 2 || y > q.y + q.h + 1 || y + th < q.y - 1)) { tagRow[it.i] = k; return { x, y, w, h: th }; }
          }
          return null;
        };
        let box = tryPlace(wFull, foc ? 14 : 9); let label = full;
        if (!box) { box = tryPlace(th + 2, 12); label = ''; }
        if (!box) continue;
        placed.push(box);
        ctx.strokeStyle = own ? '#ffd84a' : foc ? '#fff' : 'rgba(255,255,255,.45)'; ctx.lineWidth = foc ? 1.8 : 1;
        ctx.beginPath(); ctx.moveTo(clamp(cx, box.x + 4, box.x + box.w - 4), box.y + box.h); ctx.lineTo(cx, it.y - it.L * 0.9); ctx.stroke();
        rounded(box.x, box.y, box.w, box.h, 4);
        ctx.fillStyle = own ? '#ffd84a' : foc ? '#ffffff' : hs.legend ? 'rgba(143,20,24,.92)' : hs.owned ? 'rgba(110,68,0,.94)' : 'rgba(12,24,18,.82)'; ctx.fill();
        if (foc) { ctx.strokeStyle = own ? '#7a5200' : '#103d26'; ctx.lineWidth = 1.5; ctx.stroke(); }
        ctx.fillStyle = br.bg; rounded(box.x + 2, box.y + 2, th - 4, th - 4, 3); ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 0.8; ctx.stroke();
        text(String(it.r.horse.number), box.x + th / 2, box.y + th / 2 + 0.5, size - 1, br.fg, '900');
        if (label) text(label, box.x + th + 2, box.y + th / 2 + 0.5, size, foc ? '#151515' : '#fff', foc ? '800' : '700', 'left');
      }
    }

    /* ---------------- HUD ---------------- */
    function drawHud(f) {
      const sim = f.sim; const narrow = W < 600; const pad = narrow ? 6 : 12;
      const mw = narrow ? 104 : clamp(W * 0.17, 140, 196); const mh = mw * 0.52;
      const availW = narrow ? W - pad * 2 : Math.min(W - mw - pad * 3, 520);
      // 順位バー
      const bh = narrow ? 32 : 38; const cw = (availW - (narrow ? 30 : 46)) / 8;
      ctx.fillStyle = 'rgba(8,28,18,.84)'; rounded(pad, pad, availW, bh, 7); ctx.fill(); ctx.strokeStyle = 'rgba(231,199,90,.7)'; ctx.lineWidth = 1; ctx.stroke();
      text('順位', pad + (narrow ? 15 : 23), pad + bh / 2, narrow ? 9 : 12, '#e7c75a', '800');
      const x0 = pad + (narrow ? 28 : 44);
      for (const r of sim.runners) {
        chipX[r.idx] += (r.rank - 1 - chipX[r.idx]) * Math.min(1, f.dt * 9);
        const x = x0 + chipX[r.idx] * cw + 2; const br = Data.BRACKETS[r.idx]; const own = r.idx === f.rideIdx; const foc = own || r.idx === f.watchIdx;
        ctx.fillStyle = br.bg; rounded(x, pad + 5, cw - 4, bh - 10, 5); ctx.fill();
        ctx.lineWidth = foc ? 3 : 1; ctx.strokeStyle = own ? '#ffd84a' : foc ? '#7df0b2' : 'rgba(255,255,255,.4)'; ctx.stroke();
        text(String(r.idx + 1), x + (cw - 4) / 2, pad + bh / 2 + 0.5, narrow ? 13 : 17, br.fg, '900');
      }
      // 残り距離・時計
      const rem = Math.max(0, Math.ceil(race.distance - sim.leaderDist)); const y1 = pad + bh + 6;
      const boxW = narrow ? 142 : 188; const boxH = narrow ? 26 : 32;
      ctx.fillStyle = rem <= 600 && rem > 0 ? 'rgba(150,24,28,.9)' : 'rgba(8,28,18,.84)'; rounded(pad, y1, boxW, boxH, 6); ctx.fill();
      text(rem > 0 ? '残り ' + rem + 'm' : 'ゴール', pad + 9, y1 + boxH / 2 + 0.5, narrow ? 12 : 16, '#fff', '800', 'left');
      text(Engine.formatTime(f.clock), pad + boxW - 9, y1 + boxH / 2 + 0.5, narrow ? 11 : 14, '#ffe28a', '700', 'right');
      // ミニマップ
      const mx = W - pad - mw; const my = narrow ? y1 : pad;
      ctx.fillStyle = 'rgba(8,28,18,.93)'; rounded(mx, my, mw, mh, 8); ctx.fill(); ctx.strokeStyle = 'rgba(231,199,90,.7)'; ctx.lineWidth = 1; ctx.stroke();
      const S = race.info.straight; const Rr = (race.info.lap - 2 * S) / 2 / Math.PI; const aspect = Rr / (S / 2 + Rr);
      const k = Math.min((mw - 26) / 2, (mh - 24) / 2 / aspect); const ox = mx + mw / 2; const oy = my + mh / 2 + 3;
      const pt = (d, l) => { const p = Engine.trackPoint(race, d, l); return [ox + p.x * k, oy + p.y * k]; };
      const path = (from, to) => { ctx.beginPath(); for (let i = 0; i <= 60; i++) { const p = pt(lerp(from, to, i / 60), 2); if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); } };
      ctx.lineCap = 'round'; ctx.strokeStyle = race.surface === '芝' ? '#3f8a3a' : '#a37a4b'; ctx.lineWidth = narrow ? 6 : 8; path(0, race.info.lap); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,226,138,.75)'; ctx.lineWidth = 1.6; path(Math.max(sim.leaderDist, race.distance - race.info.lap * 0.98), race.distance); if (rem > 2) ctx.stroke();
      const gp = pt(race.distance, -5); const gq = pt(race.distance, 10); ctx.strokeStyle = '#ff4d4d'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(gp[0], gp[1]); ctx.lineTo(gq[0], gq[1]); ctx.stroke();
      text(race.info.venue, ox, oy, narrow ? 10 : 12, 'rgba(255,255,255,.75)', '700');
      const byRank = sim.runners.slice().sort((a, b) => b.rank - a.rank); const foc = f.rideIdx >= 0 ? f.rideIdx : f.watchIdx;
      byRank.sort((a, b) => (a.idx === foc) - (b.idx === foc));
      for (const r of byRank) {
        const p = pt(Math.min(r.dist, race.distance + 40), r.lane * 1.6); const br = Data.BRACKETS[r.idx]; const own = r.idx === foc;
        ctx.beginPath(); ctx.arc(p[0], p[1], own ? 4.6 : 3, 0, TAU); ctx.fillStyle = br.bg; ctx.fill(); ctx.lineWidth = own ? 2 : 0.8; ctx.strokeStyle = own ? '#ffd84a' : '#0b1d13'; ctx.stroke();
      }
    }

    function drawRain(f) {
      if (race.weather !== '雨') return;
      const n = Math.round(clamp(W * H / 4200, 60, 190)); const night = race.info.sky === 'night';
      ctx.strokeStyle = night ? 'rgba(190,210,255,.4)' : 'rgba(228,240,248,.52)'; ctx.lineWidth = 1.2; ctx.beginPath();
      const drift = cam.x * ppm * 0.6;
      for (let i = 0; i < n; i++) {
        const sp = 1.3 + hash(i) * 0.7; const y = ((hash(i + 7) + time * sp) % 1) * (H + 40) - 20;
        let x = (hash(i + 13) * (W + 100) - drift * (0.6 + hash(i) * 0.4) - y * 0.32) % (W + 100); if (x < 0) x += W + 100;
        ctx.moveTo(x, y); ctx.lineTo(x - 6, y + 17);
      }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(235,245,250,.5)'; ctx.lineWidth = 1;
      for (let i = 0; i < 26; i++) {
        const cyc = (time * 1.9 + hash(i * 3)) % 1; const seed = Math.floor(time * 1.9 + hash(i * 3)) * 17 + i;
        const x = hash(seed) * W; const y = lerp(trackTop + 8, trackBot, hash(seed + 5));
        ctx.globalAlpha = 1 - cyc; ctx.beginPath(); ctx.ellipse(x, y, 2 + cyc * 9, 1 + cyc * 2.6, 0, 0, TAU); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(40,56,70,.13)'; ctx.fillRect(0, 0, W, H);
    }

    function drawFlood() {
      if (race.info.sky !== 'night') return;
      const p = 0.7; const step = 42; const i0 = Math.floor((cam.x - cam.view / p / 2) / step) - 1;
      for (let i = i0; i < i0 + cam.view / p / step + 3; i++) {
        const x = sxp(i * step, p); const y = trackTop - H * 0.33;
        ctx.strokeStyle = '#8b97b8'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x, trackTop); ctx.lineTo(x, y); ctx.stroke();
        ctx.fillStyle = '#fffbe6'; ctx.fillRect(x - 13, y - 5, 26, 9);
        const g = ctx.createRadialGradient(x, y, 2, x, y, H * 0.3); g.addColorStop(0, 'rgba(255,248,210,.6)'); g.addColorStop(0.2, 'rgba(255,240,190,.18)'); g.addColorStop(1, 'rgba(255,240,190,0)');
        ctx.fillStyle = g; ctx.fillRect(x - H * 0.3, y - H * 0.3, H * 0.6, H * 0.6);
      }
    }

    function drawVignette(f) {
      if (f.slowmo <= 0.01) return;
      const v = ctx.createRadialGradient(W / 2, H * 0.6, H * 0.35, W / 2, H * 0.6, W * 0.62); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,' + 0.5 * f.slowmo + ')');
      ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
    }

    /** 1着馬がゴールした瞬間の全馬を、ゴール板を中央付近に置いて描き、切り取って保存する（直後に通常の画面で上書きされる） */
    function photograph(f) {
      const at = f.sim.finishSnapshot(); if (!at) return;
      const x = cam.x; cam.x = race.distance - cam.view * 0.08;
      skew = 0;                                             // 真横から撮る：ゴール線が垂直になり、鼻先の差がそのまま見える
      drawWorld(Object.assign({}, f, { at, dt: 0 }));
      capture(); cam.x = x; skew = SKEW;
    }
    function capture() {
      const gx = sxl(race.distance, 4);
      const h = trackBot - trackTop + H * 0.1; const w = Math.min(h * 1.75, W); const x = clamp(gx - w * 0.68, 0, W - w); const y = trackTop - H * 0.04;
      const c = root.document.createElement('canvas'); c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
      const g = c.getContext('2d'); if (!g) return;
      g.drawImage(canvas, Math.round(x * dpr), Math.round(y * dpr), c.width, c.height, 0, 0, c.width, c.height);
      g.globalCompositeOperation = 'color'; g.fillStyle = '#8c8069'; g.fillRect(0, 0, c.width, c.height);
      snap = { c, ratio: w / h };
    }

    function drawOverlay(f) {
      if (f.slowmo > 0.01) {
        const b = H * 0.06 * f.slowmo;
        ctx.fillStyle = 'rgba(0,0,0,.88)'; ctx.fillRect(0, H - b, W, b);
        ctx.globalAlpha = f.slowmo * (0.7 + 0.3 * Math.sin(time * 6));
        text('▶ SLOW  大接戦！', W / 2, H - b / 2, Math.max(11, Math.round(H * 0.032)), '#ffd84a', '900'); ctx.globalAlpha = 1;
      }
      if (f.photo > 0) {
        const s = Math.min(1, f.photo * 3);
        ctx.fillStyle = 'rgba(20,14,6,' + 0.38 * s + ')'; ctx.fillRect(0, 0, W, H);
        const w = Math.min(W * 0.72, 430); const h = H * (snap ? 0.13 : 0.19); const x = (W - w) / 2; let y = H * 0.27;
        ctx.globalAlpha = s;
        if (snap) {
          const pw = Math.min(W * 0.88, H * 0.58 * snap.ratio); const ph = pw / snap.ratio; const py = (H - ph - h) / 2 + h; y = py - h - 4;
          ctx.save(); ctx.translate(W / 2, py + ph / 2); ctx.rotate(-0.018 * (1 - s));
          ctx.fillStyle = '#f6f1e2'; ctx.fillRect(-pw / 2 - 9, -ph / 2 - 9, pw + 18, ph + 18);
          ctx.drawImage(snap.c, -pw / 2, -ph / 2, pw, ph); ctx.restore();
        }
        ctx.fillStyle = '#b3171c'; rounded(x, y, w, h, 8); ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = '#ffe28a'; ctx.stroke();
        text('写真判定', W / 2, y + h * 0.42, Math.round(h * 0.46), '#fff', '900');
        text('PHOTO FINISH', W / 2, y + h * 0.8, Math.round(h * 0.17), '#ffe28a', '700'); ctx.globalAlpha = 1;
      }
      if (f.flash > 0.01) { ctx.fillStyle = 'rgba(255,255,255,' + clamp(f.flash * (reduced ? 0.3 : 0.95), 0, 1) + ')'; ctx.fillRect(0, 0, W, H); }
    }

    /**
     * 1フレーム描画
     * f: { sim, dt, timeScale, clock, camMode, watchIdx, rideIdx, gateOpen, slowmo(0-1), flash(0-1), photo(0-1), excite(0-1), showTags }
     */
    function draw(f) {
      if (dead || !race) return;
      if (!W || !H) resize();
      if (!W || !H) return;
      time += f.dt;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      updateCamera(f);
      if (f.capture) photograph(f);
      const items = drawWorld(f);
      drawRain(f); drawWind();
      drawVignette(f);
      drawTags(items, f);
      drawHud(f);
      drawOverlay(f);
    }

    /** 背景・馬場・馬群。文字やHUDは含まない */
    function drawWorld(f) {
      drawSky(); drawFar(); drawFlood(); drawTrees(); drawStand(f.excite);
      drawTrack();
      drawRail((x) => trackTop + bendY(x), H * 0.034, 3, 2.6, true);
      drawPoles(); drawGoal(false);
      const items = drawField(f);
      updateParticles(f.dt * f.timeScale * 0.7); drawParticles();
      drawRail((x) => trackBot + H * 0.026 + bendY(x), H * 0.062, 5, 3.1, false);
      drawGoal(true);
      return items;
    }

    function destroy() { dead = true; if (ro) ro.disconnect(); root.removeEventListener('resize', resize); particles = []; }

    return { resize, reset, draw, destroy, size: () => ({ w: W, h: H, dpr }) };
  }

  /** 出馬表などに使う静止画の馬アイコン */
  function drawPortrait(canvas, horse) {
    const ctx = canvas.getContext && canvas.getContext('2d'); if (!ctx) return;
    const d = clamp(root.devicePixelRatio || 1, 1, 3); const w = canvas.clientWidth || 84; const h = canvas.clientHeight || 60;
    canvas.width = Math.round(w * d); canvas.height = Math.round(h * d); ctx.setTransform(d, 0, 0, d, 0, 0); ctx.clearRect(0, 0, w, h);
    const L = Math.min(w * 0.95, h * 1.06);
    ctx.fillStyle = 'rgba(30,40,20,.18)'; ctx.beginPath(); ctx.ellipse(w / 2, h * 0.95, L * 0.4, h * 0.035, 0, 0, TAU); ctx.fill();
    drawHorse(ctx, w / 2 - L * 0.01, h * 0.95, L, 0.32, horse, { run: 1, whip: 0, tilt: 0 });
  }

  /* ================================================================== *
   * パドック
   * ================================================================== */
  /**
   * 周回する8頭を描く。気配の違いは歩き方・汗・毛づや・耳の動きだけで表し、文字では示さない。
   * opts: { onPick(馬index) }  戻り値: { start(race), mark(注目馬indexの配列), destroy() }
   */
  function createPaddock(canvas, opts) {
    const ctx = canvas.getContext && canvas.getContext('2d'); if (!ctx) return null;
    const onPick = opts && opts.onPick;
    const calm = !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
    let race = null; let marked = []; let raf = 0; let last = 0; let time = 0; let W = 0; let H = 0; let dead = false;
    let spots = []; let drops = []; let glints = [];

    function resize() {
      const w = Math.round(canvas.clientWidth); const h = Math.round(canvas.clientHeight); if (!w || !h) return;
      const d = clamp(root.devicePixelRatio || 1, 1, 2.5);
      if (w !== W || h !== H || canvas.width !== Math.round(w * d)) { W = w; H = h; canvas.width = Math.round(w * d); canvas.height = Math.round(h * d); }
      ctx.setTransform(d, 0, 0, d, 0, 0);
    }

    /** 歩き方。hot は深くゆったり一定、tense は小刻みで首が落ち着かない */
    function gait(h, t) {
      const i = h.idx;
      if (h.paddock === 'hot') return { rate: 0.92, walk: 0.46, nod: -0.1 + 0.035 * Math.sin(t * 0.92 * TAU), ears: 0.02, dx: 0 };
      if (h.paddock === 'tense') {
        const burst = Math.max(0, Math.sin(t * 1.3 + i)); const toss = Math.sin(t * 9.5) * 0.09 * burst + Math.sin(t * 3.7 + 1) * 0.05;
        return { rate: 1.65, walk: 0.24, nod: -0.24 + toss, ears: -0.022 + 0.012 * Math.sin(t * 13), dx: Math.sin(t * 5.3) * 0.02 };
      }
      return { rate: 1.1 + hash(i) * 0.1, walk: 0.36, nod: -0.13 + 0.028 * Math.sin(t * 1.1 * TAU + i), ears: 0, dx: 0 };
    }

    function place(i, t) {
      const L = Math.min(W * 0.2, H * 0.36, 128); const a = Math.PI / 2 - (i / 8) * TAU - t * (calm ? 0.03 : 0.085);
      const rx = W / 2 - L * 0.56; const ry = H * 0.27; const depth = (Math.sin(a) + 1) / 2;
      const turn = Math.sin(a);                               // 手前は右向き、奥は左向き。両端では細く見せて向きを変える
      return { x: W / 2 + Math.cos(a) * rx, y: H * 0.62 + turn * ry, L: L * lerp(0.74, 1.08, depth), dir: (turn < 0 ? -1 : 1) * clamp(Math.abs(turn) * 1.7, 0.34, 1) };
    }

    function drawGround() {
      const night = race.info.sky === 'night'; const cx = W / 2; const cy = H * 0.62;
      ctx.fillStyle = night ? '#16233a' : '#bfd6c4'; ctx.fillRect(0, 0, W, H);
      for (let i = 0; i < 26; i++) {                          // 植え込み
        const x = (i + 0.5) * W / 26; const r = H * (0.05 + hash(i * 2.3) * 0.03);
        ctx.fillStyle = night ? '#1b3a32' : i % 3 ? '#3f7d45' : '#4f8f50'; ctx.beginPath(); ctx.arc(x, H * 0.15, r * 1.5, 0, TAU); ctx.fill();
      }
      ctx.fillStyle = night ? '#2f4a35' : '#6fa85c'; ctx.fillRect(0, H * 0.17, W, H);
      ctx.fillStyle = night ? '#7a6350' : '#c9a57c'; ctx.beginPath(); ctx.ellipse(cx, cy + H * 0.01, W * 0.495, H * 0.355, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = night ? '#35563c' : '#7bb466'; ctx.beginPath(); ctx.ellipse(cx, cy - H * 0.01, W * 0.27, H * 0.15, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 2; ctx.stroke();
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = night ? '#e8f2ea' : '#12351f';
      ctx.font = '800 ' + clamp(Math.round(H * 0.052), 11, 17) + 'px ' + FONT; ctx.fillText(race.name, cx, cy - H * 0.01, W * 0.46);
    }

    function drawOne(s, dt) {
      const h = race.horses[s.i]; const g = gait(h, time); const { x, y, L, dir } = s; const face = dir < 0 ? -1 : 1;
      ctx.fillStyle = 'rgba(40,26,10,.28)'; ctx.beginPath(); ctx.ellipse(x, y + 1, L * 0.4 * Math.abs(dir), L * 0.05, 0, 0, TAU); ctx.fill();
      ctx.save(); ctx.translate(x + g.dx * L, y); ctx.scale(dir, 1);
      drawHorse(ctx, 0, 0, L, time * g.rate + s.i * 0.31, h, { run: 0.16, whip: 0, walk: g.walk, nod: g.nod, ears: g.ears, noRider: true, flip: dir < 0 });
      if (h.paddock === 'hot') {                              // 毛づや
        ctx.strokeStyle = 'rgba(255,255,255,' + (0.3 + 0.16 * Math.sin(time * 1.8)).toFixed(3) + ')'; ctx.lineCap = 'round'; ctx.lineWidth = L * 0.022;
        ctx.beginPath(); ctx.moveTo(-L * 0.26, -L * 0.53); ctx.quadraticCurveTo(-L * 0.18, -L * 0.575, -L * 0.12, -L * 0.55); ctx.moveTo(L * 0.13, -L * 0.55); ctx.quadraticCurveTo(L * 0.2, -L * 0.51, L * 0.21, -L * 0.45); ctx.stroke();
      }
      ctx.strokeStyle = '#6b4a2c'; ctx.lineWidth = Math.max(1, L * 0.012); ctx.beginPath(); ctx.moveTo(L * 0.45, -L * 0.62); ctx.lineTo(L * 0.54, -L * 0.36); ctx.stroke();   // 引き綱
      ctx.fillStyle = '#24405e'; ctx.fillRect(L * 0.52, -L * 0.42, L * 0.1, L * 0.24); ctx.fillStyle = '#2b2b30'; ctx.fillRect(L * 0.53, -L * 0.19, L * 0.035, L * 0.19); ctx.fillRect(L * 0.58, -L * 0.19, L * 0.035, L * 0.18);
      ctx.fillStyle = '#e9b68f'; ctx.beginPath(); ctx.arc(L * 0.57, -L * 0.47, L * 0.045, 0, TAU); ctx.fill();
      ctx.restore();
      if (h.paddock === 'tense' && dt && Math.random() < dt * 5) drops.push({ x: x + face * L * (Math.random() * 0.5 - 0.1), y: y - L * (0.42 + Math.random() * 0.2), vx: (Math.random() - 0.5) * L * 0.5, vy: -L * 0.25, life: 0.7, r: L * 0.017 });
      if (h.paddock === 'hot' && dt && Math.random() < dt * 1.5) glints.push({ x: x + face * L * (Math.random() * 0.46 - 0.26), y: y - L * (0.44 + Math.random() * 0.14), life: 0.6, r: L * 0.055 });
      // 馬番と注目マーク
      const br = Data.BRACKETS[h.bracket - 1]; const q = clamp(L * 0.12, 9, 14); const ty = y - L * 0.95; const on = marked.includes(s.i);
      ctx.beginPath(); ctx.arc(x, ty, q, 0, TAU); s.tx = x; s.ty = ty; s.tr = q; ctx.fillStyle = br.bg; ctx.fill(); ctx.lineWidth = on ? 3 : 1.2; ctx.strokeStyle = on ? '#e0202c' : 'rgba(0,0,0,.5)'; ctx.stroke();
      ctx.fillStyle = br.fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = '900 ' + Math.round(q * 1.25) + 'px ' + FONT; ctx.fillText(String(h.number), x, ty + 0.5);
      if (h.legend) drawCrest(ctx, x + q * 1.9, ty - q * 0.1, q * 0.55);
    }

    function frame(now) {
      raf = 0; if (dead || !race) return;
      const dt = last ? clamp((now - last) / 1000, 0, 0.05) : 0; last = now; time += dt;
      resize();
      if (W && H) {
        drawGround();
        spots = race.horses.map((h) => Object.assign({ i: h.idx }, place(h.idx, time))).sort((a, b) => a.y - b.y);
        for (const s of spots) drawOne(s, dt);
        drops = drops.filter((p) => (p.life -= dt) > 0); glints = glints.filter((p) => (p.life -= dt) > 0);
        ctx.fillStyle = '#d6f0ff'; ctx.strokeStyle = 'rgba(40,90,130,.55)'; ctx.lineWidth = 0.6;
        for (const p of drops) { p.x += p.vx * dt; p.vy += 190 * dt; p.y += p.vy * dt; ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(1.5, p.r), 0, TAU); ctx.fill(); ctx.stroke(); }
        for (const p of glints) star(ctx, p.x, p.y, p.r * Math.sin(p.life / 0.6 * Math.PI), 4, 0.22, '#fffef0');
      }
      raf = root.requestAnimationFrame(frame);
    }

    function pick(e) {
      if (!onPick || !spots.length) return;
      const box = canvas.getBoundingClientRect(); if (!(box.width > 0 && box.height > 0)) return;
      const sx = W / box.width; const sy = H / box.height;      // CSS で拡大・縮小されていても描画座標へ戻す
      const x = (e.clientX - box.left) * sx; const y = (e.clientY - box.top) * sy;
      const front = spots.slice().reverse();                    // 手前（後から描いた馬）を優先
      const hit = front.find((s) => Math.hypot(x - s.tx, y - s.ty) <= s.tr * 1.35) ||
        front.find((s) => Math.hypot((x - s.x) / (s.L * 0.5), (y - (s.y - s.L * 0.5)) / (s.L * 0.58)) <= 1);
      if (hit) onPick(hit.i);
    }
    canvas.addEventListener('click', pick);

    return {
      start(r) { race = r; time = 0; last = 0; drops = []; glints = []; if (!raf && !dead) raf = root.requestAnimationFrame(frame); },
      mark(list) { marked = list.slice(); },
      destroy() { dead = true; if (raf) root.cancelAnimationFrame(raf); raf = 0; canvas.removeEventListener('click', pick); race = null; spots = []; drops = []; glints = []; }
    };
  }

  root.KeibaRenderer = { create, createPaddock, drawPortrait, drawHorse };
})(window);
