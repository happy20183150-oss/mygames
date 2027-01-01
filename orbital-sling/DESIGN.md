# ORBITA // 星弦スリング — 設計書 (DESIGN.md)

スマートフォン向けに設計した、**重力スリングショット型リズムゲーム**。
レーンを落ちてくるノーツを叩く従来型（バンドリ／プロセカ型）ではなく、画面全体が操作面になり、光の彗星を星の重力に捕らえて旋回させ、接線の瞬間に解き放つ新感覚の「軌道リズム×星座織り」ゲーム。

---

## 1. コアメカニクス（非レーン・全画面タッチ）

彗星（Sound Comet）は天空の天文台（Celestial Observatory）を、**直線＋円弧のC1連続な解析軌道**に沿って滑走し続ける。
プレイヤーは**画面のどこに触れても操作可能**なため、親指で次のノーツを隠さず、片手・両手どちらでも快適に遊べる。

| アクション | 名前 | 操作（スマホ） | 操作（PC） | 演出・手触り |
|---|---|---|---|---|
| **TETHER** | 軌道スリング | 進入拍で画面を長押し → 離脱拍で離す | `Z/X/F/J/K/Enter` 長押し → 離す | 重力テザーが星と結びつき、彗星が円軌道で旋回しながら和音フィルターが共鳴。離した瞬間に弦が弾けて接線射出（進入＋離脱の2判定） |
| **PULSE** | 反発プリズム | 到達拍で画面をタップ | `Z/X/F/J/K/Enter` 単押し | 菱形プリズムの頂点でシャープに反射し、軽快なベル音とともに次の軌道へ |
| **FLICK** | 位相スラッシュ | 到達拍で指定方向へフリック（22px↑） | `↑↓←→` または `WASD` | 時空を切り裂くゲートで軌道ベクトルを大きく切り替える爽快アクション |
| **BINARY** | 連星ゲート | 到達拍で2本指同時タップ（75ms猶予）／片手モード時は単押しOK | `Space` | クライマックスで対になる連星を貫く重厚なツインベル＆衝撃波 |

- **星座織り（Constellation Weaving）**: プレイ中に辿った軌道と判定結果がそのまま1枚の星座アートとして記録され、リザルト画面に表示される。`星座カード保存` でPNG書き出し、X投稿文コピーにも対応。

---

## 2. 楽曲・難易度構成（6曲 × 4難易度 = 24譜面）

### オリジナル楽曲（Web Audio API プロシージャル合成）

| ID | タイトル | ジャンル | BPM | Synth Profile |
|---|---|---|---:|---|
| `velvet-apogee` | VELVET APOGEE | Celestial Pop | 112 | `celestial_pop` |
| `luminous-pendulum` | LUMINOUS PENDULUM | Glass House | 126 | `glass_house` |
| `solar-slingshot` | SOLAR SLINGSHOT | Starlight Funk | 134 | `starlight_funk` |
| `aurora-filament` | AURORA FILAMENT | Liquid DnB | 158 | `liquid_dnb` |
| `eclipse-waltz` | ECLIPSE WALTZ | Artcore Waltz | 172 | `artcore_waltz` |
| `singularity-halo` | SINGULARITY HALO | Hyper Halo | 192 | `hyper_halo` |

### 4段階難易度

| ID | ラベル | 日本語 | レベル帯 | 使用ノーツ |
|---|---|---|---|---|
| `drift` | DRIFT | 入門 | Lv. 1–4 | `tether` + `pulse`（片手OK） |
| `groove` | GROOVE | 標準 | Lv. 5–8 | + `flick` |
| `overdrive` | OVERDRIVE | 上級 | Lv. 9–12 | + `binary` |
| `singularity` | SINGULARITY | 極限 | Lv. 13–16 | 超高密度スリング＆オートプレイ観賞向け |

---

## 3. 判定・スコア・ゲージ

- **判定ウィンドウ**: `PRISM` `±32ms` / `PERFECT` `±64ms` / `GREAT` `±108ms` / `GOOD` `±150ms` / `MISS` `±165ms`
- **重み**: `PRISM 1.0` / `PERFECT 0.96` / `GREAT 0.72` / `GOOD 0.40` / `MISS 0`（精度ベース `0〜1,000,000` 点正規化）
- **グレード**: `SSS+` (99.5%↑) / `SSS` (98.5%↑) / `SS` (96%↑) / `S` (92%↑) / `A` (85%↑) / `B` (75%↑) / `C` (60%↑) / `F`
- **シールド（HP）**: 初期100。ミスで減少し0で終了（`NO-FAIL` ON時は継続）。
- **オーバードライブ**: ゲージ100で8秒間自動発動（倍率最大8x、共鳴シマー＆黄金オーラ強化）。

---

## 4. 座標規約・イベント設計

- Canvas 2D 座標系（`+x` 右、`+y` 下）。デフォルト進行方向は上（`headingRad = -Math.PI / 2`）。
- 円弧 `arc`: 角度 `θ` は中心基準（`x = cx + r*cos(θ)`, `y = cy + r*sin(θ)`）。`sweepRad > 0` は画面上で時計回り（接線方向 `θ + Math.PI / 2`）、`sweepRad < 0` は反時計回り（接線方向 `θ - Math.PI / 2`）。
- `engine.getSnapshot()` は副作用のない純粋関数とし、効果音・VFX用イベントは `engine.drainEvents()` で明示的に消費する。

---

## 5. ファイル所有権と役割分担

| 担当 | モデル | 所有パス | 検証コマンド |
|---|---|---|---|
| **Neon（統合・契約・E2E）** | Orchestrator / Executor | `DESIGN.md`, ルート設定, `index.html`, `src/shared/**`, `src/main.tsx`, `tests/e2e/**`, `games.config.mjs` | `npm run typecheck && npm run build` |
| **Astra（楽曲・軌道・譜面・判定エンジン）** | GPT-6.3 Astra (`codex`) | `src/engine/**`, `tests/engine/**` | `npm run typecheck:engine && npm test` |
| **Opus（天文台描画・Web Audio・モバイルUI）** | Claude Opus 5.6 (`claudeAgent`) | `src/render/**`, `src/audio/**`, `src/ui/**`, `src/styles/**` | `npm run typecheck:ui` |

- `src/shared/**` は読み取り専用契約として Astra・Opus から変更しない。
- `src/engine/**` から `render` / `audio` / `ui` / `styles` を import しない。
- `src/render/**`, `src/audio/**`, `src/ui/**`, `src/styles/**` から `src/engine/**` を直接 import しない。
