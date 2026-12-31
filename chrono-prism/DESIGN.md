# CHRONO PRISM // OVERDRIVE — 設計書 (DESIGN.md)

PCブラウザで即座に遊べる、**3D Quantum-Prism Highway × カスタムGLSLシェーダー × ゼロ・ドリフトWeb Audioプロシージャルシンセ**による次世代未来型リズムゲーム。外部画像・外部音声アセットに一切依存せず、全35譜面（7曲 × 5難易度：入門 `DRIFT` 〜 人間の限界 `SINGULARITY`）を搭載する。

---

## 1. X（旧Twitter）個人開発ゲームのリサーチ分析と本作品への反映

X上で話題になる個人開発ゲーム／WebGL音ゲーの技術記事・devlog調査から抽出した「ハイクオリティに見える5つの法則」を設計基盤に組み込んだ。

| X個人開発の成功パターン | 技術・演出の要点 | CHRONO PRISM での実装 |
|---|---|---|
| **① 最初の3秒で目を奪うルック** | 複雑な3Dモデルよりもプリミティブ／インスタンス描画 × カスタムGLSL × `EffectComposer` + `UnrealBloomPass` + 色収差で一発で「未来感」を出す | Quantum Warp Tunnel・鏡面ガラスハイウェイ・32本オーディオ連動3Dモノリス・`CyberPostShader`（色収差＋オーバードライブ・プリズム縁取り） |
| **② インストール不要の軽さ＆60fps維持** | URLを開いた瞬間に起動し、`InstancedMesh` / オブジェクトプール / DPR上限制御でGPU負荷を抑えつつ滑らかに動かす | Vite + Three.js WebGL2、`preserveDrawingBuffer: true`、`pixelRatio <= 2`、プール済みノーツ＆パーティクル、WebGL不可時のCanvas2Dフォールバック |
| **③ 気持ちよさの徹底設計（Juice）** | 判定時のマイクロ画面揺れ、衝撃波リング、発光の減衰カーブ、音と視覚の完全同期（`Juice it or lose it`） | PRISM SLAM衝撃波リング、カメラパンチ＆レールバンキング、判定バー発光＆レーン垂直ライト柱、コンボ倍率進化（1x→8x） |
| **④ 既存音ゲーの常識を超える空間設計** | *Arcaea* / *Sound Voltex* / *Phigros* / *Thumper* / *Spin Rhythm XD* に着想を得た立体空間レーン・動的カメラ | **4コアレーン (`D/F/J/K`) + 左右立体FLUXレール (`S/L`) + 全幅PRISM SLAM (`Space`)**、Drop時のチルト／ロール／ワープ演出（`Full / Reduced / Static` 切替可） |
| **⑤ ズレない音同期 & シェアしたくなる導線** | `setInterval`を排し `AudioContext.currentTime` ルックアヘッド＋`AnalyserNode` FFT転送。結果カード画像でSNS拡散を誘発 | 25ms周期/120ms先読みスケジューラ（＋ヘッドレス向け `performance.now` フォールバック時計）、リアルタイムEarly/Lateバー、タイミング分布ヒストグラム、**1200×630リザルトカードPNG出力 & X投稿文コピー** |

---

## 2. コアメカニクス & 操作体系（PC最適化）

- **4コアレーン (`D` / `F` / `J` / `K`)**: 立体プリズム `tap` ノーツとネオン・エネルギーリボン `hold` ノーツ。
- **左右立体FLUXレール (`S` / `L`)**: ハイウェイ外縁の上空に浮かぶホログラフィック・レーザーレール。`HYPER` 以上で登場。
- **PRISM SLAM (`Space`)**: ハイウェイ全幅を横切る黄金プリズム衝撃波バー。`PULSE` 以上で登場。叩いた瞬間に3D衝撃波リング＋色収差スパイク＋重低音ヒットサウンド。
- **カメラ演出**: `Full` / `Reduced` / `Static` を設定画面から即切替。`DRIFT`・`PULSE` は視認性最優先で穏やか、`HYPER` 以降はレール傾斜・ドロップ加速・ロール演出が段階的に解放。
- **AUTOPLAY SHOWCASE**: `SINGULARITY`（人間の限界）の高速ストリーム＆演出を誰でも観賞できるオートプレイ対応。
- **リマップ & キャリブレーション**: 全7チャンネルのキー変更と、メトロノームに合わせた **Tap-to-Beat オーディオオフセット測定** を搭載。

---

## 3. 楽曲・難易度構成（7曲 × 5難易度 = 35譜面）

### オリジナル楽曲（すべて Web Audio API プロシージャル合成）
| ID | タイトル | ジャンル | BPM | カラーパレット |
|---|---|---|---:|---|
| `neon-horizon` | NEON HORIZON | Synthwave / Future Pop | 124 | Cyan / Magenta / Gold |
| `mirage-arcade` | MIRAGE ARCADE | Future Funk / Neon City Groove | 132 | Mint Teal / Coral Pink / Champagne Gold |
| `cybernetic-pulse` | CYBERNETIC PULSE | Cyberpunk Electro | 142 | Acid Lime / Electric Cyan / Orange |
| `astral-lattice` | ASTRAL LATTICE | Future Bass / Melodic DnB | 164 | Violet / Holo Cyan / Rose Gold |
| `quantum-fracture` | QUANTUM FRACTURE | Hi-Tech Artcore | 185 | Crimson / Ice Cyan / White |
| `seraphim-protocol` | SERAPHIM PROTOCOL | Neo-Classical Cyber-Trance | 198 | Halo Cobalt / Prism White / Sacred Gold |
| `event-horizon-zero` | EVENT HORIZON // ZERO | Cyber Speedcore Boss | 212 (106 Half) | Solar Gold / Prismatic Violet / White |

全曲に `INTRO → VERSE → BUILD → DROP → BRIDGE → FINAL → OUTRO` の構成（72〜92秒）と、Kick（実サイドチェインバス連動）・Snare/Clap/Hi-Hat/Crash・Sub/Acid/Reese Bass・5声デチューン Supersaw Pad・曲別リード・アルペジオ・ライザーを実装。

### 5段階難易度スペクトル
| ID | 表示名 | 日本語 | キー構成 | レベル帯 | 特徴 |
|---|---|---|---|---|---|
| `drift` | DRIFT | 入門 | `4K` | Lv. 2–4 | レール・スラムなし。リズムに気持ちよく乗れる基本タップ＆ホールド |
| `pulse` | PULSE | 標準 | `4K+SLAM` | Lv. 5–7 | `Space` のPRISM SLAMが加わり、ドロップの気持ちよさが開花 |
| `hyper` | HYPER | 上級 | `6K+SLAM` | Lv. 8–11 | 左右 `S/L` FLUXレール解禁。16分グルーヴ・カメラバンキング |
| `overdrive` | OVERDRIVE | 激ムズ | `6K+SLAM` | Lv. 12–14 | 高速ストリーム・同時押し・両手レール連動 |
| `singularity` | SINGULARITY | 人間の限界 | `6K+SLAM` | Lv. 15–18 | 超高密度ストリーム・コードスラム・動的フェーズワープ演出 |

---

## 4. 判定・スコア・オーバードライブ

- **判定ウィンドウ**: `PRISM` `±25ms` / `PERFECT` `±50ms` / `GREAT` `±90ms` / `GOOD` `±135ms` / `MISS` `±155ms`
- **スコア**: 1,000,000点満点の正規化スコア（判定重み＋オーバーレイ倍率ではなく精度ベースで公平比較）。
- **グレード**: `SSS+` (99.5%↑) / `SSS` (98.5%↑) / `SS` (96%↑) / `S` (92%↑) / `A` (85%↑) / `B` (75%↑) / `C` (60%↑) / `F`
- **オーバードライブ**: ゲージ 0→100 で自動発動（8秒間・倍率最大 `8x`・画面縁がプリズム発光）。
- **シールド（HP）**: 初期 100。ヒット回復・ミス減少。`NO-FAIL` ON時は失敗せず完走可能。

---

## 5. ファイル所有権と役割分担

| 担当 | モデル | 所有パス | 検証コマンド |
|---|---|---|---|
| **Neon（統合・契約・E2E）** | Orchestrator (Neon) / Executor | `DESIGN.md`, ルート設定, `index.html`, `src/shared/**`, `src/main.tsx`, `tests/e2e/**` | `npm run typecheck && npm run build` |
| **Astra（楽曲・譜面・判定エンジン）** | GPT-6.3 Astra (`codex`) | `src/engine/**`, `tests/engine/**` | `npm run typecheck:engine && npm test` |
| **Opus（3Dシェーダー・Web Audio・UI）** | Claude Opus 5.6 (`claudeAgent`) | `src/render/**`, `src/audio/**`, `src/ui/**`, `src/styles/**` | `npm run typecheck:ui` |

- `src/shared/**` は読み取り専用契約として Astra・Opus から変更しない。
- `src/render/**`, `src/audio/**`, `src/ui/**` から `src/engine/**` を直接 import しない。
