/* G1 ドリームダービー — Web Audio による効果音（すべて手続き生成・外部ファイルなし） */
(function (root) {
  'use strict';

  let ctx = null;
  let master = null;
  let muted = false;
  let unavailable = false;
  let noiseBuf = null;
  let crowd = null;
  let rain = null;
  let lastHoof = 0;
  let fanfareGain = null;       // ファンファーレ専用の出力。止めるときはここごと切り離す
  let fanfareNodes = [];
  let bus = null;               // 設定中は brass/tone/noise の出力先と音源をファンファーレ側に集める

  /** AudioContextはユーザー操作後に初めて生成する */
  function ensure() {
    if (ctx || unavailable) return ctx;
    const AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) { unavailable = true; return null; }
    try {
      ctx = new AC();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16; comp.ratio.value = 5;
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.75;
      master.connect(comp); comp.connect(ctx.destination);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    } catch (e) { unavailable = true; ctx = null; }
    return ctx;
  }

  function unlock() {
    const c = ensure();
    if (c && c.state === 'suspended') { const p = c.resume(); if (p && p.catch) p.catch(() => {}); }
    return !!c;
  }

  /** 再生可能なときだけ実行。例外は握りつぶしてゲームを止めない */
  function play(fn) {
    if (muted || !ensure() || ctx.state !== 'running') return;
    try { fn(ctx, ctx.currentTime + 0.01); } catch (e) { /* 音は失敗しても続行 */ }
  }

  function env(t, a, peak, hold, rel) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.setValueAtTime(peak, t + a + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + hold + rel);
    return g;
  }
  const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);

  const out = () => bus || master;
  const track = (src) => { if (bus) fanfareNodes.push(src); };

  /** 金管風の音 */
  function brass(t, midi, dur, vol) {
    const g = env(t, 0.035, vol, Math.max(0.02, dur - 0.09), 0.13);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.Q.value = 1.1;
    f.frequency.setValueAtTime(500, t);
    f.frequency.linearRampToValueAtTime(3200, t + 0.07);
    f.frequency.linearRampToValueAtTime(1900, t + dur);
    f.connect(g); g.connect(out());
    [-5, 5].forEach((det) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth'; o.frequency.value = hz(midi); o.detune.value = det;
      o.connect(f); o.start(t); o.stop(t + dur + 0.25);
      track(o);
    });
  }

  function tone(t, type, f0, f1, dur, vol) {
    const o = ctx.createOscillator(); const g = env(t, 0.006, vol, 0.01, dur);
    o.type = type; o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    o.connect(g); g.connect(out()); o.start(t); o.stop(t + dur + 0.1); track(o);
  }

  function noise(t, dur, type, freq, q, vol) {
    const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = env(t, 0.004, vol, 0.004, dur);
    s.connect(f); f.connect(g); g.connect(out());
    s.start(t, Math.random()); s.stop(t + dur + 0.1); track(s);
  }

  /** オリジナルのG1ファンファーレ（約4.6秒） */
  function fanfare() {
    stopFanfare();
    play((c, t0) => {
      const b = 0.155;
      const line = [
        [0, 67, 1], [1, 67, 1], [2, 67, 1], [3, 72, 3], [6, 67, 1], [7, 72, 1], [8, 76, 4],
        [12, 74, 1], [13, 74, 1], [14, 76, 1], [15, 77, 3], [18, 74, 1], [19, 77, 1], [20, 79, 8]
      ];
      const harm = [[3, 64, 3], [3, 60, 3], [8, 72, 4], [8, 67, 4], [8, 60, 4], [15, 74, 3], [15, 65, 3], [20, 76, 8], [20, 72, 8], [20, 60, 8], [20, 48, 8]];
      fanfareGain = c.createGain(); fanfareGain.connect(master);
      bus = fanfareGain;
      try {
        line.forEach((n) => brass(t0 + n[0] * b, n[1], n[2] * b, 0.13));
        harm.forEach((n) => brass(t0 + n[0] * b, n[1], n[2] * b, 0.065));
        [0, 3, 8, 12, 15, 20].forEach((k) => { tone(t0 + k * b, 'sine', 105, 48, 0.3, 0.3); });
        noise(t0 + 20 * b, 1.3, 'highpass', 6500, 0.4, 0.09);
      } finally { bus = null; }
    });
  }
  /** 金管・ティンパニ・シンバルをまとめて短くフェードし、音源の停止とノードの切り離しまで行う */
  function stopFanfare() {
    if (!fanfareGain) return;
    release(fanfareNodes, [fanfareGain], 0.05);
    fanfareGain = null; fanfareNodes = [];
  }
  /** gains を sec 秒で絞ってから sources を止め、グラフから外す */
  function release(sources, gains, sec) {
    const live = ctx.state === 'running'; const t = ctx.currentTime; const end = live ? t + sec : t;
    gains.forEach((g) => { try { g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0, t, sec / 4); } catch (e) { /* 続行 */ } });
    sources.forEach((s) => { try { s.stop(end); } catch (e) { /* 既に停止 */ } });
    const cut = () => sources.concat(gains).forEach((n) => { try { n.disconnect(); } catch (e) { /* 切断済み */ } });
    if (live) root.setTimeout(cut, sec * 1000 + 60); else cut();
  }

  function gate() {
    play((c, t) => {
      noise(t, 0.16, 'bandpass', 2300, 1.2, 0.6);
      noise(t + 0.03, 0.3, 'bandpass', 760, 2.5, 0.45);
      tone(t, 'square', 320, 90, 0.16, 0.16);
      tone(t + 0.02, 'triangle', 1480, 1390, 0.35, 0.08);
    });
  }

  /** 蹄音：3拍子のギャロップ。interval=1完歩の秒数, level=0..1 */
  function hoofbeats(interval, level, wet) {
    if (muted || !ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    if (now - lastHoof < interval) return;
    lastHoof = now;
    play((c, t) => {
      [0, 0.17, 0.33].forEach((k, i) => {
        const at = t + k * interval + Math.random() * 0.012;
        tone(at, 'sine', 118 - i * 9, 44, 0.09, 0.26 * level);
        noise(at, 0.05, wet ? 'bandpass' : 'lowpass', wet ? 1250 : 520, 0.8, 0.22 * level);
      });
    });
  }

  function loopNoise(type, freq, q) {
    const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.value = 0;
    s.connect(f); f.connect(g); g.connect(master); s.start();
    return { s, f, g };
  }

  /** 歓声。level 0..1 を毎フレーム渡してよい */
  function setCrowd(level) {
    if (!ctx || ctx.state !== 'running') return;
    try {
      if (!crowd) {
        crowd = [loopNoise('bandpass', 620, 0.7), loopNoise('bandpass', 1350, 0.9)];
        const lfo = ctx.createOscillator(); const lg = ctx.createGain();
        lfo.frequency.value = 0.43; lg.gain.value = 130; lfo.connect(lg); lg.connect(crowd[0].f.frequency); lfo.start();
        crowd.lfo = lfo;
      }
      const t = ctx.currentTime; const l = Math.max(0, Math.min(1, level));
      crowd[0].g.gain.setTargetAtTime(l * 0.24, t, 0.25);
      crowd[1].g.gain.setTargetAtTime(l * l * 0.17, t, 0.25);
    } catch (e) { /* 続行 */ }
  }
  function setRain(on) {
    if (!ctx || ctx.state !== 'running') return;
    if (!on && !rain) return;
    try {
      if (!rain) rain = loopNoise('highpass', 3800, 0.3);
      rain.g.gain.setTargetAtTime(on ? 0.028 : 0, ctx.currentTime, 0.4);
    } catch (e) { /* 続行 */ }
  }

  const skill = (own) => play((c, t) => {
    const v = own ? 0.13 : 0.05;
    [76, 81, 85, 88].forEach((m, i) => tone(t + i * 0.055, 'triangle', hz(m), hz(m), 0.42, v));
    if (own) noise(t, 0.5, 'highpass', 5200, 0.5, 0.05);
  });
  const whip = () => play((c, t) => { noise(t, 0.055, 'highpass', 2600, 0.7, 0.4); noise(t + 0.02, 0.03, 'bandpass', 1300, 1, 0.3); });
  const overheat = () => play((c, t) => { tone(t, 'sawtooth', 240, 95, 0.4, 0.13); });
  const click = () => play((c, t) => tone(t, 'triangle', 880, 700, 0.05, 0.07));
  const stamp = () => play((c, t) => { tone(t, 'sine', 210, 90, 0.09, 0.25); noise(t, 0.04, 'lowpass', 1500, 0.7, 0.2); });
  const error = () => play((c, t) => { tone(t, 'square', 196, 190, 0.09, 0.05); tone(t + 0.11, 'square', 165, 160, 0.13, 0.05); });
  const shutter = () => play((c, t) => {
    [0, 0.075].forEach((k, i) => { noise(t + k, 0.035, 'bandpass', i ? 2500 : 4300, 1.6, 0.6); tone(t + k, 'square', 1250 - i * 400, 380, 0.03, 0.1); });
    tone(t, 'sine', 3100, 3100, 0.7, 0.025);
  });
  const payout = () => play((c, t) => {
    [72, 76, 79, 84].forEach((m, i) => tone(t + i * 0.09, 'square', hz(m), hz(m), 0.2, 0.06));
    for (let i = 0; i < 7; i++) tone(t + 0.4 + i * 0.06, 'triangle', 2100 + (i % 3) * 420, 2100 + (i % 3) * 420, 0.09, 0.06);
  });
  const bigWin = () => play((c, t) => {
    const b = 0.14;
    [[0, 72], [1, 72], [2, 72], [3, 76], [5, 74], [6, 76], [7, 79], [9, 84]].forEach((n, i, a) => {
      const d = ((a[i + 1] ? a[i + 1][0] : 15) - n[0]) * b;
      brass(t + n[0] * b, n[1], d, 0.11); brass(t + n[0] * b, n[1] - 8, d, 0.05); brass(t + n[0] * b, n[1] - 24, d, 0.06);
    });
    for (let i = 0; i < 22; i++) tone(t + 1.3 + i * 0.05, 'triangle', 1700 + Math.random() * 1700, 1700, 0.1, 0.04);
    noise(t + 9 * b, 1.6, 'highpass', 6000, 0.4, 0.1);
  });
  const lose = () => play((c, t) => { [67, 65, 62].forEach((m, i) => tone(t + i * 0.19, 'triangle', hz(m), hz(m) * (i === 2 ? 0.94 : 1), 0.3, 0.07)); });
  const trophy = () => play((c, t) => { [79, 83, 86, 91, 95].forEach((m, i) => tone(t + i * 0.1, 'sine', hz(m), hz(m), 0.9, 0.08)); });

  function setMuted(m) {
    muted = !!m;
    if (master && ctx) master.gain.setTargetAtTime(muted ? 0 : 0.75, ctx.currentTime, 0.03);
    return muted;
  }
  /** レース画面を離れるときに環境音を止める。ループ音源は破棄し、次に必要になったとき作り直す */
  function hush() {
    stopFanfare();
    if (crowd) { release(crowd.map((n) => n.s).concat(crowd.lfo || []), crowd.map((n) => n.g), 0.4); crowd = null; }
    if (rain) { release([rain.s], [rain.g], 0.4); rain = null; }
  }

  root.KeibaAudio = {
    unlock, setMuted, isMuted: () => muted, isAvailable: () => !unavailable,
    fanfare, stopFanfare, gate, hoofbeats, setCrowd, setRain, skill, whip, overheat, shutter,
    payout, bigWin, lose, trophy, click, stamp, error, hush
  };
})(window);
